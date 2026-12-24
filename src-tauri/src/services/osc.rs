//! ローカルループバック限定の VRChat OSC 座標受信および Leader/Follower 共存リレーサービス。

#[cfg(test)]
use super::osc_protocol::OSC_ADDR_CAMERA_POSE;
pub use super::osc_protocol::validate_osc_config;
use super::osc_protocol::{CONFLICT_ERROR_MARKER, format_socket_addr};
use super::osc_relay::{ActiveRelay, run_relay_loop, try_subscribe_follower};
use crate::error::AppError;
use crate::models::osc::{OscConfig, OscPoseEvent, OscRelayRole, OscStatus, Pose};
use chrono::{DateTime, Utc};
use std::collections::HashMap;
use std::io::ErrorKind;
use std::net::SocketAddr;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Instant;
use tokio::net::UdpSocket;
use tokio::sync::oneshot;
use tokio::task::JoinHandle;

/// OSC 座標受信時にフロントエンドへ送出するイベント名
pub const EVENT_OSC_POSE: &str = "navigator://osc-pose";

/// OSC リレーロール変化時にフロントエンドへ送出するイベント名
pub const EVENT_OSC_STATUS: &str = "navigator://osc-status";

/// 既定のアプリ識別子
pub const DEFAULT_APP_ID: &str = "machirun-navigator";

static GLOBAL_OSC: OnceLock<Arc<OscState>> = OnceLock::new();

/// 稼働中の OSC 受信タスクハンドル
pub struct OscRunning {
    stop_tx: oneshot::Sender<()>,
    join_handle: JoinHandle<()>,
}

impl OscRunning {
    pub fn is_finished(&self) -> bool {
        self.join_handle.is_finished()
    }

    pub async fn stop(self) {
        let _ = self.stop_tx.send(());
        let _ = self.join_handle.await;
    }

    pub fn signal_stop(self) {
        let _ = self.stop_tx.send(());
        self.join_handle.abort();
    }
}

/// 共有 OSC 状態コンテナ
pub struct OscState {
    service: Mutex<OscService>,
    latest_pose: Arc<Mutex<Option<Pose>>>,
    last_received_at: Arc<Mutex<Option<DateTime<Utc>>>>,
}

impl OscState {
    pub fn new() -> Self {
        Self {
            service: Mutex::new(OscService::new()),
            latest_pose: Arc::new(Mutex::new(None)),
            last_received_at: Arc::new(Mutex::new(None)),
        }
    }

    pub fn status(&self) -> OscStatus {
        let latest_pose = self.latest_pose.lock().ok().and_then(|g| *g);
        let last_received_at = self.last_received_at.lock().ok().and_then(|g| *g);
        match self.service.lock() {
            Ok(service) => service.status(latest_pose, last_received_at),
            Err(_) => OscStatus {
                is_listening: false,
                host: OscConfig::default().host,
                recv_port: OscConfig::default().recv_port,
                relay_role: OscRelayRole::Stopped,
                latest_pose,
                last_received_at,
            },
        }
    }

    pub fn take_running(&self) -> Option<OscRunning> {
        self.service.lock().ok()?.take_running()
    }

    pub fn set_running(&self, config: OscConfig, running: OscRunning, initial_role: OscRelayRole) {
        if let Ok(mut service) = self.service.lock() {
            service.set_running(config, running, initial_role);
        }
    }

    pub fn set_relay_role(&self, role: OscRelayRole) {
        if let Ok(mut service) = self.service.lock() {
            service.set_relay_role(role);
        }
    }

    pub fn set_conflict(&self, config: &OscConfig) {
        if let Ok(mut service) = self.service.lock() {
            service.set_conflict(config.clone());
        }
    }

    pub fn latest_pose_arc(&self) -> Arc<Mutex<Option<Pose>>> {
        Arc::clone(&self.latest_pose)
    }

    pub fn last_received_at_arc(&self) -> Arc<Mutex<Option<DateTime<Utc>>>> {
        Arc::clone(&self.last_received_at)
    }
}

impl Default for OscState {
    fn default() -> Self {
        Self::new()
    }
}

pub fn global_osc_state() -> Arc<OscState> {
    Arc::clone(GLOBAL_OSC.get_or_init(|| Arc::new(OscState::new())))
}

pub fn stop_global_osc_on_shutdown() {
    if let Some(state) = GLOBAL_OSC.get()
        && let Some(running) = state.take_running()
    {
        running.signal_stop();
    }
}

pub fn is_port_conflict_error(err: &AppError) -> bool {
    matches!(err, AppError::Osc(msg) if msg.contains(CONFLICT_ERROR_MARKER))
}

/// VRChat からの OSC 座標受信および設定・リレー状態を管理するサービス
pub struct OscService {
    config: OscConfig,
    relay_role: OscRelayRole,
    running: Option<OscRunning>,
}

impl OscService {
    pub fn new() -> Self {
        Self {
            config: OscConfig::default(),
            relay_role: OscRelayRole::Stopped,
            running: None,
        }
    }

    pub fn is_listening(&self) -> bool {
        self.running.as_ref().is_some_and(|r| !r.is_finished())
    }

    pub fn take_running(&mut self) -> Option<OscRunning> {
        self.relay_role = OscRelayRole::Stopped;
        self.running.take()
    }

    pub fn set_running(&mut self, config: OscConfig, running: OscRunning, role: OscRelayRole) {
        self.config = config;
        self.relay_role = role;
        self.running = Some(running);
    }

    pub fn set_relay_role(&mut self, role: OscRelayRole) {
        self.relay_role = role;
    }

    pub fn set_conflict(&mut self, config: OscConfig) {
        self.config = config;
        self.relay_role = OscRelayRole::Conflict;
        self.running = None;
    }

    pub fn status(
        &self,
        latest_pose: Option<Pose>,
        last_received_at: Option<DateTime<Utc>>,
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
        }
    }
}

impl Default for OscService {
    fn default() -> Self {
        Self::new()
    }
}

/// 起動直後の受信タスク・初期ロール
pub struct SpawnedOscListener {
    pub running: OscRunning,
    pub initial_role: OscRelayRole,
}

/// Leader / Follower 共存リレー付き OSC 受信タスクを起動する
pub async fn spawn_osc_listener_with_options<F, R>(
    config: &OscConfig,
    app_id: &str,
    latest_pose: Arc<Mutex<Option<Pose>>>,
    last_received_at: Arc<Mutex<Option<DateTime<Utc>>>>,
    on_pose: F,
    on_role: R,
) -> Result<SpawnedOscListener, AppError>
where
    F: Fn(OscPoseEvent) + Send + 'static,
    R: Fn(OscRelayRole) + Send + 'static,
{
    let validated = validate_osc_config(config.clone())?;
    let bind_str = format_socket_addr(&validated.host, validated.recv_port);
    let bind_addr: SocketAddr = bind_str
        .parse()
        .map_err(|_| AppError::InvalidConfig(format!("無効な OSC アドレスです: {bind_str}")))?;

    let (active, initial_role) = match UdpSocket::bind(bind_addr).await {
        Ok(socket) => (
            ActiveRelay::Leader {
                socket,
                subscribers: HashMap::new(),
            },
            OscRelayRole::Leader,
        ),
        Err(err) if err.kind() == ErrorKind::AddrInUse => {
            let (socket, session_nonce) =
                try_subscribe_follower(bind_addr.ip(), bind_addr, app_id).await?;
            (
                ActiveRelay::Follower {
                    socket,
                    leader_addr: bind_addr,
                    session_nonce,
                    last_leader_seen: Instant::now(),
                },
                OscRelayRole::Follower,
            )
        }
        Err(err) => {
            return Err(AppError::Osc(format!(
                "UDP ポート {bind_addr} のバインドに失敗しました: {err}"
            )));
        }
    };

    let (stop_tx, stop_rx) = oneshot::channel();
    let app_id_owned = app_id.to_string();
    let join_handle = tokio::spawn(run_relay_loop(
        active,
        bind_addr,
        app_id_owned,
        stop_rx,
        latest_pose,
        last_received_at,
        on_pose,
        on_role,
    ));

    Ok(SpawnedOscListener {
        running: OscRunning {
            stop_tx,
            join_handle,
        },
        initial_role,
    })
}

#[cfg(test)]
#[path = "osc_tests.rs"]
mod tests;
