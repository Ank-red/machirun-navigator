//! ローカルループバック限定の `VRChat` OSC 座標受信・テレメトリ単一送信調停アダプタ（`toolkit-machirun` 接続層）。

use crate::error::AppError;
use crate::models::osc::{
    OscBindMode, OscConfig, OscPoseEvent, OscRelayRole, OscRuntimeInfo, OscStatus, Pose,
    TelemetryOwnerRole, TelemetryOwnershipStatus,
};
use chrono::{DateTime, TimeZone, Utc};
use std::sync::{Arc, Mutex, OnceLock};
use toolkit_machirun::{
    OscPosePacket, OscRelayError, OscRelayHandle, SharedPoseState, TelemetryCoordinator,
    TelemetryPeerIdentity,
};

/// OSC 座標受信時にフロントエンドへ送出するイベント名
pub const EVENT_OSC_POSE: &str = "navigator://osc-pose";

/// OSC リレーロール変化時にフロントエンドへ送出するイベント名
pub const EVENT_OSC_STATUS: &str = "navigator://osc-status";

/// 既定のアプリ識別子
pub const DEFAULT_APP_ID: &str = "machirun-navigator";

/// テレメトリ調停で他アプリへ通知する表示名
pub const DEFAULT_APP_DISPLAY_NAME: &str = "Machirun Navigator";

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

/// 共有 OSC・テレメトリ調停状態コンテナ
pub struct OscState {
    service: Mutex<OscService>,
    shared: SharedPoseState,
    telemetry: Mutex<Option<TelemetryCoordinator>>,
}

impl OscState {
    /// 共有設定を初期読込した状態で `OscState` を生成する
    pub fn new() -> Self {
        let initial_config = toolkit_machirun::load_shared_osc_config(None);
        Self::with_config(initial_config)
    }

    /// 指定した初期設定で `OscState` を生成する
    pub fn with_config(config: OscConfig) -> Self {
        Self {
            service: Mutex::new(OscService::new(config)),
            shared: SharedPoseState::default(),
            telemetry: Mutex::new(None),
        }
    }

    /// リレーワーカーと共有する最新座標状態ハンドルを返す
    pub fn shared_pose_state(&self) -> SharedPoseState {
        self.shared.clone()
    }

    /// 現在 OSC 受信タスクが稼働中か返す
    pub fn is_listening(&self) -> bool {
        self.service.lock().is_ok_and(|s| s.is_listening())
    }

    /// 共有 OSC 設定ファイルを再読込し、非稼働中であれば内部設定へも反映して返す
    pub fn shared_osc_config(&self) -> OscConfig {
        let loaded = toolkit_machirun::load_shared_osc_config(None);
        if let Ok(mut service) = self.service.lock()
            && !service.is_listening()
        {
            service.effective_mode = loaded.mode;
            service.config = loaded.clone();
        }
        loaded
    }

    /// 検証済み OSC 設定を共有ファイルへ保存し、非稼働中であれば内部設定へも反映する
    pub fn save_osc_config(&self, config: &OscConfig) -> Result<OscConfig, AppError> {
        let saved =
            toolkit_machirun::save_shared_osc_config(config, None).map_err(map_relay_error)?;
        if let Ok(mut service) = self.service.lock()
            && !service.is_listening()
        {
            service.effective_mode = saved.mode;
            service.config = saved.clone();
        }
        Ok(saved)
    }

    /// 現在の受信・リレー状態スナップショットを取得する
    pub fn status(&self) -> OscStatus {
        let latest_pose = self.shared.latest_pose.lock().ok().and_then(|g| *g);
        let last_received_at_ms = self.shared.last_received_at_ms.lock().ok().and_then(|g| *g);
        let last_received_at = last_received_at_ms.map(ms_to_utc);
        if let Ok(service) = self.service.lock() {
            service.status(latest_pose, last_received_at, last_received_at_ms)
        } else {
            let default_cfg = OscConfig::default();
            OscStatus {
                is_listening: false,
                mode: default_cfg.mode,
                host: default_cfg.host,
                recv_port: default_cfg.recv_port,
                bound_port: None,
                relay_role: OscRelayRole::Stopped,
                latest_pose,
                last_received_at,
                last_received_at_ms,
            }
        }
    }

    /// 指定されたセッション番号が現在も最新かどうかを判定する
    pub fn is_current_session(&self, session_id: u64) -> bool {
        self.service
            .lock()
            .is_ok_and(|s| s.session_id == session_id)
    }

    /// 新しいリスナー起動用に世代番号を採番すると同時に稼働中ハンドルを取り出す
    pub fn begin_new_session(&self) -> (u64, Option<OscRelayHandle>) {
        if let Ok(mut service) = self.service.lock() {
            let sid = service.next_session_id();
            let prev = service.take_running();
            (sid, prev)
        } else {
            (1, None)
        }
    }

    /// 世代番号を進めて進行中起動を無効化しつつ稼働中のリレーハンドルを取り出す
    pub fn take_running(&self) -> Option<OscRelayHandle> {
        let mut service = self.service.lock().ok()?;
        let _ = service.next_session_id();
        service.take_running()
    }

    /// 新たに起動したリレーハンドル・初期ロール・実効ポート情報を登録する（テスト用）
    #[cfg(test)]
    pub fn set_running(
        &self,
        config: OscConfig,
        handle: OscRelayHandle,
        initial_role: OscRelayRole,
        runtime: OscRuntimeInfo,
    ) {
        if let Ok(mut service) = self.service.lock() {
            let sid = service.session_id;
            service.set_running(config, handle, initial_role, runtime, sid);
        }
    }

    /// 世代番号が一致する場合のみ起動完了したリレーハンドルを登録する
    pub fn set_running_for_session(
        &self,
        session_id: u64,
        config: OscConfig,
        handle: OscRelayHandle,
        initial_role: OscRelayRole,
        runtime: OscRuntimeInfo,
    ) -> Result<(), OscRelayHandle> {
        if let Ok(mut service) = self.service.lock() {
            if service.session_id != session_id {
                return Err(handle);
            }
            service.set_running(config, handle, initial_role, runtime, session_id);
            Ok(())
        } else {
            Err(handle)
        }
    }

    /// 同一セッション稼働中のみリレーロール（Leader / Follower 等）を更新する
    pub fn set_relay_role_for_session(&self, session_id: u64, role: OscRelayRole) -> bool {
        if let Ok(mut service) = self.service.lock()
            && service.session_id == session_id
            && service.is_listening()
        {
            service.set_relay_role(role);
            return true;
        }
        false
    }

    /// 世代番号が一致する場合のみポート競合状態を記録する
    pub fn set_conflict_for_session(&self, session_id: u64, config: &OscConfig) -> bool {
        if let Ok(mut service) = self.service.lock()
            && service.session_id == session_id
        {
            service.set_conflict(config.clone());
            return true;
        }
        false
    }

    /// プロセス間のテレメトリ単一送信オーナー権を同期する（OSC 受信稼働中かつオプトイン時のみ参加）
    pub fn sync_telemetry_ownership(&self, opted_in: bool) -> TelemetryOwnershipStatus {
        let eligible = opted_in && self.is_listening();
        let Ok(mut guard) = self.telemetry.lock() else {
            return TelemetryOwnershipStatus::default();
        };
        if guard.is_none() {
            if !eligible {
                return TelemetryOwnershipStatus {
                    role: TelemetryOwnerRole::Disabled,
                    ..TelemetryOwnershipStatus::default()
                };
            }
            *guard = TelemetryCoordinator::new(
                TelemetryPeerIdentity {
                    app_id: DEFAULT_APP_ID.to_string(),
                    display_name: DEFAULT_APP_DISPLAY_NAME.to_string(),
                },
                None,
            )
            .ok();
        }
        if let Some(coordinator) = guard.as_mut() {
            coordinator.sync(eligible)
        } else if eligible {
            TelemetryOwnershipStatus {
                role: TelemetryOwnerRole::Owner,
                owner_app_id: Some(DEFAULT_APP_ID.to_string()),
                owner_display_name: Some(DEFAULT_APP_DISPLAY_NAME.to_string()),
                active_peer_count: 1,
            }
        } else {
            TelemetryOwnershipStatus::default()
        }
    }

    /// 自プロセスのテレメトリ送信オーナー登録を即時解放する
    pub fn leave_telemetry(&self) {
        if let Ok(mut guard) = self.telemetry.lock()
            && let Some(coordinator) = guard.as_mut()
        {
            coordinator.leave();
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

/// アプリ終了時（同期コンテキスト）に停止シグナルを送出しテレメトリオーナー権を解放する
pub fn stop_global_osc_on_shutdown() {
    if let Some(state) = GLOBAL_OSC.get() {
        state.leave_telemetry();
        if let Some(handle) = state.take_running() {
            handle.signal_stop();
        }
    }
}

/// 非同期コンテキスト（自動更新適用直前など）でテレメトリ解放と OSC 停止完了まで待機する
pub async fn stop_global_osc_async() {
    if let Some(state) = GLOBAL_OSC.get() {
        state.leave_telemetry();
        if let Some(handle) = state.take_running() {
            handle.stop().await;
        }
    }
}

/// 受信設定を検証する（`toolkit-machirun` へ委譲）
pub fn validate_osc_config(config: OscConfig) -> Result<OscConfig, AppError> {
    toolkit_machirun::validate_osc_config(config).map_err(map_relay_error)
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
    effective_mode: OscBindMode,
    bound_port: Option<u16>,
    relay_role: OscRelayRole,
    session_id: u64,
    running: Option<OscRelayHandle>,
}

impl OscService {
    fn new(config: OscConfig) -> Self {
        let effective_mode = config.mode;
        Self {
            config,
            effective_mode,
            bound_port: None,
            relay_role: OscRelayRole::Stopped,
            session_id: 0,
            running: None,
        }
    }

    fn is_listening(&self) -> bool {
        self.running.as_ref().is_some_and(|r| !r.is_finished())
    }

    fn next_session_id(&mut self) -> u64 {
        self.session_id = self.session_id.wrapping_add(1);
        self.session_id
    }

    fn take_running(&mut self) -> Option<OscRelayHandle> {
        self.relay_role = OscRelayRole::Stopped;
        self.bound_port = None;
        self.effective_mode = self.config.mode;
        self.running.take()
    }

    fn set_running(
        &mut self,
        config: OscConfig,
        handle: OscRelayHandle,
        role: OscRelayRole,
        runtime: OscRuntimeInfo,
        session_id: u64,
    ) {
        self.config = config;
        self.effective_mode = runtime.effective_mode;
        self.bound_port = Some(runtime.bound_port);
        self.relay_role = role;
        self.session_id = session_id;
        self.running = Some(handle);
    }

    fn set_relay_role(&mut self, role: OscRelayRole) {
        self.relay_role = role;
    }

    fn set_conflict(&mut self, config: OscConfig) {
        self.effective_mode = config.mode;
        self.config = config;
        self.bound_port = None;
        self.relay_role = OscRelayRole::Conflict;
        self.running = None;
    }

    fn status(
        &self,
        latest_pose: Option<Pose>,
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
            mode: if is_listening {
                self.effective_mode
            } else {
                self.config.mode
            },
            host: self.config.host.clone(),
            recv_port: self.config.recv_port,
            bound_port: if is_listening { self.bound_port } else { None },
            relay_role,
            latest_pose,
            last_received_at,
            last_received_at_ms,
        }
    }
}

/// `OSCQuery` 自動割当または Leader / Follower 共存リレー付き OSC 受信タスクを起動する
pub async fn spawn_osc_listener<F, R>(
    config: &OscConfig,
    app_id: &str,
    shared: SharedPoseState,
    on_pose: F,
    on_role: R,
) -> Result<(OscRelayHandle, OscRelayRole, OscRuntimeInfo), OscRelayError>
where
    F: Fn(OscPoseEvent) + Send + 'static,
    R: Fn(OscRelayRole) + Send + 'static,
{
    let spawned = toolkit_machirun::spawn_osc_listener(
        config,
        app_id,
        shared,
        move |packet| on_pose(to_pose_event(packet)),
        on_role,
    )
    .await?;
    Ok((spawned.handle, spawned.initial_role, spawned.runtime))
}

/// `OscRelayError` を `AppError` へ変換し、ポート競合判定フラグも返す
pub fn convert_spawn_error(err: OscRelayError) -> (AppError, bool) {
    let is_conflict = err.is_port_conflict();
    (map_relay_error(err), is_conflict)
}

#[cfg(test)]
mod tests;
