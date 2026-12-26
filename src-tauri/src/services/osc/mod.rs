//! ローカルループバック限定の `VRChat` OSC 座標受信アダプタ（`toolkit-vr::osc_relay` 接続層）。

use crate::error::AppError;
use crate::models::osc::{OscConfig, OscPoseEvent, OscRelayRole, OscStatus};
use chrono::{DateTime, TimeZone, Utc};
use std::sync::{Arc, Mutex, OnceLock};
use toolkit_vr::osc_relay::{self, OscPosePacket, OscRelayError, OscRelayHandle, SharedPoseState};

/// OSC 座標受信時にフロントエンドへ送出するイベント名
pub const EVENT_OSC_POSE: &str = "navigator://osc-pose";

/// OSC リレーロール変化時にフロントエンドへ送出するイベント名
pub const EVENT_OSC_STATUS: &str = "navigator://osc-status";

/// 既定のアプリ識別子
pub const DEFAULT_APP_ID: &str = "machirun-navigator";

static GLOBAL_OSC: OnceLock<Arc<OscState>> = OnceLock::new();

fn ms_to_utc(ms: i64) -> DateTime<Utc> {
    Utc.timestamp_millis_opt(ms)
        .single()
        .unwrap_or_else(Utc::now)
}

fn map_relay_error(err: OscRelayError) -> AppError {
    match err {
        OscRelayError::InvalidConfig(msg) => AppError::InvalidConfig(msg),
        OscRelayError::PortConflict(msg) | OscRelayError::Io(msg) => AppError::Osc(msg),
    }
}

/// 共有 OSC 状態コンテナ
pub struct OscState {
    service: Mutex<OscService>,
    shared: SharedPoseState,
}

impl OscState {
    /// 空の共有 OSC 状態を生成する
    pub fn new() -> Self {
        Self {
            service: Mutex::new(OscService::new()),
            shared: SharedPoseState::default(),
        }
    }

    /// リレーワーカーと共有する最新座標状態ハンドルを返す
    pub fn shared_pose_state(&self) -> SharedPoseState {
        self.shared.clone()
    }

    /// 現在の受信・リレー状態スナップショットを取得する
    pub fn status(&self) -> OscStatus {
        let latest_pose = self.shared.latest_pose.lock().ok().and_then(|g| *g);
        let last_received_at_ms = self.shared.last_received_at_ms.lock().ok().and_then(|g| *g);
        let last_received_at = last_received_at_ms.map(ms_to_utc);
        match self.service.lock() {
            Ok(service) => service.status(latest_pose, last_received_at, last_received_at_ms),
            Err(_) => OscStatus {
                is_listening: false,
                host: OscConfig::default().host,
                recv_port: OscConfig::default().recv_port,
                relay_role: OscRelayRole::Stopped,
                latest_pose,
                last_received_at,
                last_received_at_ms,
            },
        }
    }

    /// 稼働中のリレーハンドルを取り出して状態を停止へ戻す
    pub fn take_running(&self) -> Option<OscRelayHandle> {
        self.service.lock().ok()?.take_running()
    }

    /// 新たに起動したリレーハンドルと初期ロールを登録する
    pub fn set_running(
        &self,
        config: OscConfig,
        handle: OscRelayHandle,
        initial_role: OscRelayRole,
    ) {
        if let Ok(mut service) = self.service.lock() {
            service.set_running(config, handle, initial_role);
        }
    }

    /// 稼働中のリレーロール（Leader / Follower 等）を更新する
    pub fn set_relay_role(&self, role: OscRelayRole) {
        if let Ok(mut service) = self.service.lock() {
            service.set_relay_role(role);
        }
    }

    /// ポート競合状態を記録する
    pub fn set_conflict(&self, config: &OscConfig) {
        if let Ok(mut service) = self.service.lock() {
            service.set_conflict(config.clone());
        }
    }
}

impl Default for OscState {
    fn default() -> Self {
        Self::new()
    }
}

/// プロセス全体で共有する `OscState` シングルトンを返す
pub fn global_osc_state() -> Arc<OscState> {
    Arc::clone(GLOBAL_OSC.get_or_init(|| Arc::new(OscState::new())))
}

/// アプリ終了時（同期コンテキスト）に停止シグナルを送出する
pub fn stop_global_osc_on_shutdown() {
    if let Some(state) = GLOBAL_OSC.get()
        && let Some(handle) = state.take_running()
    {
        handle.signal_stop();
    }
}

/// 非同期コンテキスト（自動更新適用直前など）で `Yield` / `Unsub` 送出完了まで待機して停止する
pub async fn stop_global_osc_async() {
    if let Some(state) = GLOBAL_OSC.get()
        && let Some(handle) = state.take_running()
    {
        handle.stop().await;
    }
}

/// 受信設定を検証する（`toolkit-vr::osc_relay` へ委譲）
pub fn validate_osc_config(config: OscConfig) -> Result<OscConfig, AppError> {
    osc_relay::validate_osc_config(config).map_err(map_relay_error)
}

/// `OscPosePacket` をフロントエンド通知用 `OscPoseEvent` へ変換する
pub fn to_pose_event(packet: OscPosePacket) -> OscPoseEvent {
    OscPoseEvent {
        pose: packet.pose,
        received_at: ms_to_utc(packet.received_at_ms),
        received_at_ms: packet.received_at_ms,
    }
}

struct OscService {
    config: OscConfig,
    relay_role: OscRelayRole,
    running: Option<OscRelayHandle>,
}

impl OscService {
    fn new() -> Self {
        Self {
            config: OscConfig::default(),
            relay_role: OscRelayRole::Stopped,
            running: None,
        }
    }

    fn is_listening(&self) -> bool {
        self.running.as_ref().is_some_and(|r| !r.is_finished())
    }

    fn take_running(&mut self) -> Option<OscRelayHandle> {
        self.relay_role = OscRelayRole::Stopped;
        self.running.take()
    }

    fn set_running(&mut self, config: OscConfig, handle: OscRelayHandle, role: OscRelayRole) {
        self.config = config;
        self.relay_role = role;
        self.running = Some(handle);
    }

    fn set_relay_role(&mut self, role: OscRelayRole) {
        self.relay_role = role;
    }

    fn set_conflict(&mut self, config: OscConfig) {
        self.config = config;
        self.relay_role = OscRelayRole::Conflict;
        self.running = None;
    }

    fn status(
        &self,
        latest_pose: Option<toolkit_vr::osc_relay::Pose>,
        last_received_at: Option<DateTime<Utc>>,
        last_received_at_ms: Option<i64>,
    ) -> OscStatus {
        let is_listening = self.is_listening();
        let relay_role = if is_listening {
            self.relay_role
        } else if self.relay_role == OscRelayRole::Conflict {
            OscRelayRole::Conflict
        } else {
            OscRelayRole::Stopped
        };
        OscStatus {
            is_listening,
            host: self.config.host.clone(),
            recv_port: self.config.recv_port,
            relay_role,
            latest_pose,
            last_received_at,
            last_received_at_ms,
        }
    }
}

/// Leader / Follower 共存リレー付き OSC 受信タスクを起動する
pub async fn spawn_osc_listener<F, R>(
    config: &OscConfig,
    app_id: &str,
    shared: SharedPoseState,
    on_pose: F,
    on_role: R,
) -> Result<(OscRelayHandle, OscRelayRole), OscRelayError>
where
    F: Fn(OscPoseEvent) + Send + 'static,
    R: Fn(OscRelayRole) + Send + 'static,
{
    let spawned = osc_relay::spawn_osc_listener(
        config,
        app_id,
        shared,
        move |packet| on_pose(to_pose_event(packet)),
        on_role,
    )
    .await?;
    Ok((spawned.handle, spawned.initial_role))
}

/// `OscRelayError` を `AppError` へ変換し、ポート競合判定フラグも返す
pub fn convert_spawn_error(err: OscRelayError) -> (AppError, bool) {
    let is_conflict = err.is_port_conflict();
    (map_relay_error(err), is_conflict)
}

#[cfg(test)]
mod tests;
