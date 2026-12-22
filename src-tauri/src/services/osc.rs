//! ローカルループバック限定の VRChat OSC 座標受信および Leader/Follower 共存リレーサービス。
//!
//! 外部ネットワークからの意図しないパケット受け入れや公開バインドを防ぐため、
//! `127.0.0.1` / `localhost` / `::1` のみバインドを許可し、`SO_REUSEADDR` は使用しない。
//! 複数 Machirun アプリが同一ポートを同時利用できるよう、制御メッセージ
//! `/machirun/osc/{sub,ack,unsub,yield}` を用いた自律ループバック中継を提供する。

use crate::error::AppError;
use crate::models::osc::{OscConfig, OscPoseEvent, OscRelayRole, OscStatus, Pose};
use chrono::{DateTime, Utc};
use rosc::{OscMessage, OscPacket, OscType};
use std::collections::HashMap;
use std::io::ErrorKind;
use std::net::SocketAddr;
use std::sync::atomic::{AtomicI32, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tokio::net::UdpSocket;
use tokio::sync::oneshot;
use tokio::task::JoinHandle;

/// VRChat ユーザーカメラの座標・姿勢エンドポイント
pub const OSC_ADDR_CAMERA_POSE: &str = "/usercamera/Pose";

/// OSC 座標受信時にフロントエンドへ送出するイベント名
pub const EVENT_OSC_POSE: &str = "navigator://osc-pose";

/// OSC リレーロール変化時にフロントエンドへ送出するイベント名
pub const EVENT_OSC_STATUS: &str = "navigator://osc-status";

/// リレー制御メッセージの共通プレフィックス（中継・ポーズ抽出の対象外）
const RELAY_ADDR_PREFIX: &str = "/machirun/osc/";
const RELAY_ADDR_SUB: &str = "/machirun/osc/sub";
const RELAY_ADDR_ACK: &str = "/machirun/osc/ack";
const RELAY_ADDR_UNSUB: &str = "/machirun/osc/unsub";
const RELAY_ADDR_YIELD: &str = "/machirun/osc/yield";

/// 既定のアプリ識別子
pub const DEFAULT_APP_ID: &str = "machirun-navigator";

/// Leader が同時管理する最大購読者数
const MAX_SUBSCRIBERS: usize = 16;

/// 購読者登録の有効期限（ハートビート途絶時の自動掃除）
const SUBSCRIBER_TTL: Duration = Duration::from_secs(6);

/// 購読者テーブルの定期掃除間隔
const SUBSCRIBER_SWEEP_INTERVAL: Duration = Duration::from_secs(2);

/// Follower 初回・再購読時の再送間隔および合計タイムアウト
const SUB_RETRY_DELAY: Duration = Duration::from_millis(100);
const SUB_TOTAL_TIMEOUT: Duration = Duration::from_millis(250);

/// Follower のハートビート再送間隔
const HEARTBEAT_INTERVAL: Duration = Duration::from_secs(2);

/// Leader 無応答とみなして自動昇格・再購読へ移行するまでの時間
const LEADER_TIMEOUT: Duration = Duration::from_secs(5);

/// 昇格・再購読の両方が失敗した際の再試行間隔
const PROMOTE_RETRY_INTERVAL: Duration = Duration::from_millis(150);

/// フロントエンド UI 向けのリアルタイム座標通知最小間隔（最大 10Hz）
const UI_EMIT_INTERVAL: Duration = Duration::from_millis(100);

/// ポート競合エラー文言に含まれる識別キーワード
const CONFLICT_ERROR_MARKER: &str = "他のアプリケーション";

/// グローバル OSC 共有状態（終了時の安全解放にも対応）
static GLOBAL_OSC: OnceLock<Arc<OscState>> = OnceLock::new();

/// ハンドシェイク nonce 採番カウンタ
static NONCE_COUNTER: AtomicI32 = AtomicI32::new(1);

/// 稼働中の OSC 受信タスクハンドル
pub struct OscRunning {
    stop_tx: oneshot::Sender<()>,
    join_handle: JoinHandle<()>,
}

impl OscRunning {
    /// 受信タスクが終了済みかどうかを返す
    pub fn is_finished(&self) -> bool {
        self.join_handle.is_finished()
    }

    /// 受信ループへ停止通知を送り、UDP ソケットが解放されるまで待機する
    pub async fn stop(self) {
        let _ = self.stop_tx.send(());
        let _ = self.join_handle.await;
    }

    /// 非同期待機なしで停止シグナルを送りタスクを中断する（アプリ終了時用）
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
    /// 既定状態でコンテナを初期化する
    pub fn new() -> Self {
        Self {
            service: Mutex::new(OscService::new()),
            latest_pose: Arc::new(Mutex::new(None)),
            last_received_at: Arc::new(Mutex::new(None)),
        }
    }

    /// 現在の稼働ステータスを取得する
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

    /// 稼働中ハンドルを取り出す
    pub fn take_running(&self) -> Option<OscRunning> {
        self.service.lock().ok()?.take_running()
    }

    /// 稼働中ハンドルと適用設定・初期ロールを保存する
    pub fn set_running(&self, config: OscConfig, running: OscRunning, initial_role: OscRelayRole) {
        if let Ok(mut service) = self.service.lock() {
            service.set_running(config, running, initial_role);
        }
    }

    /// 現在のリレーロールを更新する
    pub fn set_relay_role(&self, role: OscRelayRole) {
        if let Ok(mut service) = self.service.lock() {
            service.set_relay_role(role);
        }
    }

    /// 非 Machirun アプリ占有による競合状態を記録する
    pub fn set_conflict(&self, config: &OscConfig) {
        if let Ok(mut service) = self.service.lock() {
            service.set_conflict(config.clone());
        }
    }

    /// 最新座標保持バッファの参照を返す
    pub fn latest_pose_arc(&self) -> Arc<Mutex<Option<Pose>>> {
        Arc::clone(&self.latest_pose)
    }

    /// 最終受信時刻保持バッファの参照を返す
    pub fn last_received_at_arc(&self) -> Arc<Mutex<Option<DateTime<Utc>>>> {
        Arc::clone(&self.last_received_at)
    }
}

impl Default for OscState {
    fn default() -> Self {
        Self::new()
    }
}

/// アプリ全体で共有する `OscState` を取得する
pub fn global_osc_state() -> Arc<OscState> {
    Arc::clone(GLOBAL_OSC.get_or_init(|| Arc::new(OscState::new())))
}

/// 終了・アップデート前にグローバル OSC 受信タスクを即時停止する
pub fn stop_global_osc_on_shutdown() {
    if let Some(state) = GLOBAL_OSC.get()
        && let Some(running) = state.take_running()
    {
        running.signal_stop();
    }
}

/// エラーが非 Machirun アプリ占有によるポート競合かどうかを判定する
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
    /// 既定設定（`127.0.0.1` / 受信 `9001`）でサービスを生成する
    pub fn new() -> Self {
        Self {
            config: OscConfig::default(),
            relay_role: OscRelayRole::Stopped,
            running: None,
        }
    }

    /// OSC 受信ループが稼働中かどうかを返す
    pub fn is_listening(&self) -> bool {
        self.running.as_ref().is_some_and(|r| !r.is_finished())
    }

    /// 稼働中ハンドルを取り出し、ロールを停止中へ戻す
    pub fn take_running(&mut self) -> Option<OscRunning> {
        self.relay_role = OscRelayRole::Stopped;
        self.running.take()
    }

    /// 稼働中ハンドルと適用設定・初期ロールを登録する
    pub fn set_running(&mut self, config: OscConfig, running: OscRunning, role: OscRelayRole) {
        self.config = config;
        self.relay_role = role;
        self.running = Some(running);
    }

    /// 稼働中のリレーロールを更新する
    pub fn set_relay_role(&mut self, role: OscRelayRole) {
        self.relay_role = role;
    }

    /// 外部アプリ占有による競合状態を記録する
    pub fn set_conflict(&mut self, config: OscConfig) {
        self.config = config;
        self.relay_role = OscRelayRole::Conflict;
        self.running = None;
    }

    /// 現在の稼働ステータススナップショットを構築する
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

/// 購読中 Follower ピア情報
#[derive(Debug, Clone)]
struct SubscriberEntry {
    app_id: String,
    last_seen: Instant,
}

/// パース済みリレー制御メッセージ
#[derive(Debug, Clone, PartialEq, Eq)]
enum RelayControl {
    Sub { nonce: i32, app_id: String },
    Ack { nonce: i32, leader_port: i32 },
    Unsub { app_id: String },
    Yield { leader_port: i32 },
    Other,
}

enum ActiveRelay {
    Leader {
        socket: UdpSocket,
        sender: UdpSocket,
        subscribers: HashMap<SocketAddr, SubscriberEntry>,
    },
    Follower {
        socket: UdpSocket,
        leader_addr: SocketAddr,
        nonce: i32,
        last_leader_seen: Instant,
    },
}

/// 起動直後の受信タスク・初期ロール・実バインド結果
pub struct SpawnedOscListener {
    /// 稼働タスクハンドル
    pub running: OscRunning,
    /// 起動時点で確定したリレー動作ロール
    pub initial_role: OscRelayRole,
}

/// OSC 接続設定を検証・正規化する（ループバックアドレスのみ許可）
pub fn validate_osc_config(config: OscConfig) -> Result<OscConfig, AppError> {
    let raw_host = config.host.trim();
    if raw_host.is_empty() {
        return Err(AppError::InvalidConfig("OSC ホストが空です".to_string()));
    }
    let normalized_host = if raw_host == "127.0.0.1" || raw_host.eq_ignore_ascii_case("localhost") {
        "127.0.0.1".to_string()
    } else if raw_host == "::1" || raw_host == "[::1]" {
        "::1".to_string()
    } else {
        return Err(AppError::InvalidConfig(format!(
            "OSC ホストはループバックアドレス（127.0.0.1 / localhost / ::1）のみ指定できます: {raw_host}"
        )));
    };
    if config.recv_port == 0 {
        return Err(AppError::InvalidConfig(
            "OSC 受信ポートには 1〜65535 を指定してください".to_string(),
        ));
    }
    Ok(OscConfig {
        host: normalized_host,
        recv_port: config.recv_port,
    })
}

/// ホストとポートから IPv4 / IPv6 両対応のソケットアドレス文字列を組み立てる
fn format_socket_addr(host: &str, port: u16) -> String {
    if host.contains(':') {
        format!("[{host}]:{port}")
    } else {
        format!("{host}:{port}")
    }
}

/// 送信専用・Follower 受信用エフェメラルバインドアドレス文字列を返す
fn ephemeral_bind_addr(host: &str) -> &'static str {
    if host.contains(':') {
        "[::1]:0"
    } else {
        "127.0.0.1:0"
    }
}

/// リレー起動時に一意性の高い nonce を採番する
fn next_nonce() -> i32 {
    let seq = NONCE_COUNTER.fetch_add(1, Ordering::Relaxed);
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| (d.subsec_nanos() & 0x7FFF_FFFF) as i32);
    nanos.wrapping_add(seq)
}

/// 座標コールバックおよびロール変化通知付きの Leader/Follower リレーを起動する
pub async fn spawn_osc_listener_with_options<FPose, FRole>(
    config: &OscConfig,
    app_id: &str,
    latest_pose: Arc<Mutex<Option<Pose>>>,
    last_received_at: Arc<Mutex<Option<DateTime<Utc>>>>,
    on_pose: FPose,
    on_role_change: FRole,
) -> Result<SpawnedOscListener, AppError>
where
    FPose: Fn(OscPoseEvent) + Send + 'static,
    FRole: Fn(OscRelayRole) + Send + 'static,
{
    let validated = validate_osc_config(config.clone())?;
    let bind_addr = format_socket_addr(&validated.host, validated.recv_port);
    let ephemeral_addr = ephemeral_bind_addr(&validated.host);
    let leader_addr: SocketAddr = bind_addr
        .parse()
        .map_err(|err| AppError::InvalidConfig(format!("OSC アドレスが不正です: {err}")))?;
    let port = validated.recv_port;
    let app_id_owned = app_id.to_string();

    let (initial_relay, initial_role) = match UdpSocket::bind(&bind_addr).await {
        Ok(socket) => {
            let sender = UdpSocket::bind(ephemeral_addr).await.map_err(|err| {
                AppError::Osc(format!("OSC 送信用ソケットの作成に失敗しました: {err}"))
            })?;
            (
                ActiveRelay::Leader {
                    socket,
                    sender,
                    subscribers: HashMap::new(),
                },
                OscRelayRole::Leader,
            )
        }
        Err(err) if err.kind() == ErrorKind::AddrInUse => {
            let follower_socket = UdpSocket::bind(ephemeral_addr).await.map_err(|bind_err| {
                AppError::Osc(format!(
                    "OSC 共有受信用ソケットの作成に失敗しました: {bind_err}"
                ))
            })?;
            let nonce = next_nonce();
            if perform_subscribe_handshake(&follower_socket, leader_addr, nonce, &app_id_owned)
                .await
            {
                (
                    ActiveRelay::Follower {
                        socket: follower_socket,
                        leader_addr,
                        nonce,
                        last_leader_seen: Instant::now(),
                    },
                    OscRelayRole::Follower,
                )
            } else {
                return Err(AppError::Osc(format!(
                    "UDP ポート {bind_addr} は他のアプリケーション（Machirun 非対応）で使用されています。別のポートを指定するか、競合しているアプリを終了してください。"
                )));
            }
        }
        Err(err) => {
            return Err(AppError::Osc(format!(
                "UDP ポート {bind_addr} のバインドに失敗しました: {err}"
            )));
        }
    };

    let (stop_tx, mut stop_rx) = oneshot::channel();
    let join_handle = tokio::spawn(async move {
        let mut state = initial_relay;
        let mut current_role = initial_role;
        let mut buf = [0u8; 4096];
        let mut last_emitted: Option<Instant> = None;

        loop {
            let next_transition = match &mut state {
                ActiveRelay::Leader {
                    socket,
                    sender,
                    subscribers,
                } => {
                    let local_addr = socket.local_addr().ok();
                    let mut sweep = tokio::time::interval(SUBSCRIBER_SWEEP_INTERVAL);
                    sweep.tick().await;

                    loop {
                        tokio::select! {
                            _ = &mut stop_rx => {
                                broadcast_yield(sender, subscribers, port).await;
                                break;
                            }
                            _ = sweep.tick() => {
                                prune_expired_subscribers(subscribers);
                            }
                            recv = socket.recv_from(&mut buf) => {
                                let Ok((len, src)) = recv else { continue };
                                let payload = &buf[..len];
                                if let Some(ctrl) = parse_relay_control(payload) {
                                    handle_leader_control(
                                        ctrl,
                                        src,
                                        local_addr,
                                        port,
                                        sender,
                                        subscribers,
                                    ).await;
                                    continue;
                                }
                                forward_to_subscribers(sender, subscribers, payload).await;
                                process_pose_payload(
                                    payload,
                                    &latest_pose,
                                    &last_received_at,
                                    &mut last_emitted,
                                    &on_pose,
                                );
                            }
                        }
                    }

                    None
                }
                ActiveRelay::Follower {
                    socket,
                    leader_addr: target_leader,
                    nonce,
                    last_leader_seen,
                } => {
                    let mut heartbeat = tokio::time::interval(HEARTBEAT_INTERVAL);
                    heartbeat.tick().await;
                    let mut watchdog = tokio::time::interval(Duration::from_millis(250));
                    watchdog.tick().await;
                    let mut need_promote = false;
                    let mut stopped = false;

                    loop {
                        tokio::select! {
                            _ = &mut stop_rx => {
                                if let Ok(bytes) = encode_unsub(&app_id_owned) {
                                    let _ = socket.send_to(&bytes, *target_leader).await;
                                }
                                stopped = true;
                                break;
                            }
                            _ = heartbeat.tick() => {
                                if let Ok(bytes) = encode_sub(*nonce, &app_id_owned) {
                                    let _ = socket.send_to(&bytes, *target_leader).await;
                                }
                            }
                            _ = watchdog.tick() => {
                                if last_leader_seen.elapsed() >= LEADER_TIMEOUT {
                                    need_promote = true;
                                    break;
                                }
                            }
                            recv = socket.recv_from(&mut buf) => {
                                let Ok((len, src)) = recv else { continue };
                                if !src.ip().is_loopback() {
                                    continue;
                                }
                                let payload = &buf[..len];
                                if let Some(ctrl) = parse_relay_control(payload) {
                                    match ctrl {
                                        RelayControl::Ack { nonce: ack_nonce, .. }
                                            if ack_nonce == *nonce =>
                                        {
                                            *last_leader_seen = Instant::now();
                                        }
                                        RelayControl::Yield { .. } => {
                                            need_promote = true;
                                            break;
                                        }
                                        _ => {}
                                    }
                                    continue;
                                }
                                *last_leader_seen = Instant::now();
                                process_pose_payload(
                                    payload,
                                    &latest_pose,
                                    &last_received_at,
                                    &mut last_emitted,
                                    &on_pose,
                                );
                            }
                        }
                    }

                    if stopped {
                        break;
                    }
                    if need_promote { Some(true) } else { None }
                }
            };

            if next_transition != Some(true) {
                break;
            }

            // Follower から Leader への昇格または別 Leader への再購読を試みる
            let mut promoted: Option<ActiveRelay> = None;
            loop {
                tokio::select! {
                    _ = &mut stop_rx => break,
                    result = try_promote_or_resubscribe(&bind_addr, ephemeral_addr, leader_addr, &app_id_owned) => {
                        match result {
                            Some(new_relay) => {
                                promoted = Some(new_relay);
                                break;
                            }
                            None => {
                                if current_role != OscRelayRole::Conflict {
                                    current_role = OscRelayRole::Conflict;
                                    on_role_change(OscRelayRole::Conflict);
                                }
                                tokio::select! {
                                    _ = &mut stop_rx => break,
                                    _ = tokio::time::sleep(PROMOTE_RETRY_INTERVAL) => {}
                                }
                            }
                        }
                    }
                }
            }

            let Some(next_relay) = promoted else {
                break;
            };
            let next_role = match &next_relay {
                ActiveRelay::Leader { .. } => OscRelayRole::Leader,
                ActiveRelay::Follower { .. } => OscRelayRole::Follower,
            };
            state = next_relay;
            if current_role != next_role {
                current_role = next_role;
                on_role_change(next_role);
            }
        }
    });

    Ok(SpawnedOscListener {
        running: OscRunning {
            stop_tx,
            join_handle,
        },
        initial_role,
    })
}

async fn try_promote_or_resubscribe(
    bind_addr: &str,
    ephemeral_addr: &str,
    leader_addr: SocketAddr,
    app_id: &str,
) -> Option<ActiveRelay> {
    match UdpSocket::bind(bind_addr).await {
        Ok(socket) => {
            let sender = UdpSocket::bind(ephemeral_addr).await.ok()?;
            Some(ActiveRelay::Leader {
                socket,
                sender,
                subscribers: HashMap::new(),
            })
        }
        Err(err) if err.kind() == ErrorKind::AddrInUse => {
            let follower_socket = UdpSocket::bind(ephemeral_addr).await.ok()?;
            let nonce = next_nonce();
            if perform_subscribe_handshake(&follower_socket, leader_addr, nonce, app_id).await {
                Some(ActiveRelay::Follower {
                    socket: follower_socket,
                    leader_addr,
                    nonce,
                    last_leader_seen: Instant::now(),
                })
            } else {
                None
            }
        }
        Err(_) => None,
    }
}

/// 0ms / 100ms の最大 2 回 `/machirun/osc/sub` を送信し、合計 250ms 以内の `ack` を待つ
async fn perform_subscribe_handshake(
    socket: &UdpSocket,
    leader_addr: SocketAddr,
    nonce: i32,
    app_id: &str,
) -> bool {
    let Ok(sub_bytes) = encode_sub(nonce, app_id) else {
        return false;
    };
    let start = Instant::now();
    let deadline = start + SUB_TOTAL_TIMEOUT;
    let retry_at = start + SUB_RETRY_DELAY;
    let mut sent_retry = false;
    let mut buf = [0u8; 512];

    let _ = socket.send_to(&sub_bytes, leader_addr).await;

    loop {
        let now = Instant::now();
        if now >= deadline {
            return false;
        }
        let next_wake = if !sent_retry && retry_at < deadline {
            retry_at
        } else {
            deadline
        };
        let wait = next_wake.saturating_duration_since(now);

        match tokio::time::timeout(wait, socket.recv_from(&mut buf)).await {
            Ok(Ok((len, src))) => {
                if !src.ip().is_loopback() {
                    continue;
                }
                if matches!(
                    parse_relay_control(&buf[..len]),
                    Some(RelayControl::Ack { nonce: ack_nonce, .. }) if ack_nonce == nonce
                ) {
                    return true;
                }
            }
            Ok(Err(_)) => continue,
            Err(_) => {
                if !sent_retry && Instant::now() < deadline {
                    sent_retry = true;
                    let _ = socket.send_to(&sub_bytes, leader_addr).await;
                } else {
                    return false;
                }
            }
        }
    }
}

async fn handle_leader_control(
    ctrl: RelayControl,
    src: SocketAddr,
    local_addr: Option<SocketAddr>,
    leader_port: u16,
    sender: &UdpSocket,
    subscribers: &mut HashMap<SocketAddr, SubscriberEntry>,
) {
    if !src.ip().is_loopback() || src.port() == 0 || local_addr == Some(src) {
        return;
    }

    match ctrl {
        RelayControl::Sub { nonce, app_id } => {
            prune_expired_subscribers(subscribers);
            if !subscribers.contains_key(&src)
                && subscribers.len() >= MAX_SUBSCRIBERS
                && let Some(oldest_addr) = subscribers
                    .iter()
                    .min_by_key(|(_, entry)| entry.last_seen)
                    .map(|(addr, _)| *addr)
            {
                subscribers.remove(&oldest_addr);
            }
            subscribers.insert(
                src,
                SubscriberEntry {
                    app_id,
                    last_seen: Instant::now(),
                },
            );
            if let Ok(bytes) = encode_ack(nonce, leader_port) {
                let _ = sender.send_to(&bytes, src).await;
            }
        }
        RelayControl::Unsub { app_id } => {
            subscribers.retain(|addr, entry| {
                if *addr == src {
                    return false;
                }
                !(addr.ip() == src.ip() && entry.app_id == app_id)
            });
        }
        RelayControl::Ack { .. } | RelayControl::Yield { .. } | RelayControl::Other => {}
    }
}

fn prune_expired_subscribers(subscribers: &mut HashMap<SocketAddr, SubscriberEntry>) {
    subscribers.retain(|_, entry| entry.last_seen.elapsed() <= SUBSCRIBER_TTL);
}

async fn forward_to_subscribers(
    sender: &UdpSocket,
    subscribers: &mut HashMap<SocketAddr, SubscriberEntry>,
    payload: &[u8],
) {
    prune_expired_subscribers(subscribers);
    let targets: Vec<SocketAddr> = subscribers.keys().copied().collect();
    for addr in targets {
        let _ = sender.send_to(payload, addr).await;
    }
}

async fn broadcast_yield(
    sender: &UdpSocket,
    subscribers: &mut HashMap<SocketAddr, SubscriberEntry>,
    leader_port: u16,
) {
    prune_expired_subscribers(subscribers);
    let Ok(bytes) = encode_yield(leader_port) else {
        return;
    };
    let targets: Vec<SocketAddr> = subscribers.keys().copied().collect();
    for addr in targets {
        let _ = sender.send_to(&bytes, addr).await;
    }
}

fn process_pose_payload<F>(
    payload: &[u8],
    latest_pose: &Arc<Mutex<Option<Pose>>>,
    last_received_at: &Arc<Mutex<Option<DateTime<Utc>>>>,
    last_emitted: &mut Option<Instant>,
    on_pose: &F,
) where
    F: Fn(OscPoseEvent) + Send + 'static,
{
    let Ok((_, packet)) = rosc::decoder::decode_udp(payload) else {
        return;
    };
    if let Some(pose) = extract_pose_from_packet(&packet) {
        let received_at = Utc::now();
        if let Ok(mut guard) = latest_pose.lock() {
            *guard = Some(pose);
        }
        if let Ok(mut guard) = last_received_at.lock() {
            *guard = Some(received_at);
        }
        let should_emit = last_emitted.is_none_or(|prev| prev.elapsed() >= UI_EMIT_INTERVAL);
        if should_emit {
            *last_emitted = Some(Instant::now());
            on_pose(OscPoseEvent { pose, received_at });
        }
    }
}

fn parse_relay_control(payload: &[u8]) -> Option<RelayControl> {
    let (_, OscPacket::Message(msg)) = rosc::decoder::decode_udp(payload).ok()? else {
        return None;
    };
    if !msg.addr.starts_with(RELAY_ADDR_PREFIX) {
        return None;
    }
    match msg.addr.as_str() {
        RELAY_ADDR_SUB => match msg.args.as_slice() {
            [OscType::Int(nonce), OscType::String(app_id)] => Some(RelayControl::Sub {
                nonce: *nonce,
                app_id: app_id.clone(),
            }),
            _ => Some(RelayControl::Other),
        },
        RELAY_ADDR_ACK => match msg.args.as_slice() {
            [OscType::Int(nonce), OscType::Int(leader_port)] => Some(RelayControl::Ack {
                nonce: *nonce,
                leader_port: *leader_port,
            }),
            _ => Some(RelayControl::Other),
        },
        RELAY_ADDR_UNSUB => match msg.args.as_slice() {
            [OscType::String(app_id)] => Some(RelayControl::Unsub {
                app_id: app_id.clone(),
            }),
            _ => Some(RelayControl::Other),
        },
        RELAY_ADDR_YIELD => match msg.args.as_slice() {
            [OscType::Int(leader_port)] => Some(RelayControl::Yield {
                leader_port: *leader_port,
            }),
            _ => Some(RelayControl::Other),
        },
        _ => Some(RelayControl::Other),
    }
}

fn encode_osc_message(addr: &str, args: Vec<OscType>) -> Result<Vec<u8>, rosc::OscError> {
    rosc::encoder::encode(&OscPacket::Message(OscMessage {
        addr: addr.to_string(),
        args,
    }))
}

fn encode_sub(nonce: i32, app_id: &str) -> Result<Vec<u8>, rosc::OscError> {
    encode_osc_message(
        RELAY_ADDR_SUB,
        vec![OscType::Int(nonce), OscType::String(app_id.to_string())],
    )
}

fn encode_ack(nonce: i32, leader_port: u16) -> Result<Vec<u8>, rosc::OscError> {
    encode_osc_message(
        RELAY_ADDR_ACK,
        vec![OscType::Int(nonce), OscType::Int(i32::from(leader_port))],
    )
}

fn encode_unsub(app_id: &str) -> Result<Vec<u8>, rosc::OscError> {
    encode_osc_message(RELAY_ADDR_UNSUB, vec![OscType::String(app_id.to_string())])
}

fn encode_yield(leader_port: u16) -> Result<Vec<u8>, rosc::OscError> {
    encode_osc_message(RELAY_ADDR_YIELD, vec![OscType::Int(i32::from(leader_port))])
}

/// OSC パケット（単一メッセージまたはバンドル）から `/usercamera/Pose` を抽出する
fn extract_pose_from_packet(packet: &OscPacket) -> Option<Pose> {
    match packet {
        OscPacket::Message(msg) if msg.addr == OSC_ADDR_CAMERA_POSE => parse_pose_args(&msg.args),
        OscPacket::Message(_) => None,
        OscPacket::Bundle(bundle) => bundle
            .content
            .iter()
            .rev()
            .find_map(extract_pose_from_packet),
    }
}

/// OSC 引数配列から空間座標・姿勢（x, y, z, rx, ry, rz）を取り出す
fn parse_pose_args(args: &[OscType]) -> Option<Pose> {
    if args.len() < 3 {
        return None;
    }
    let x = osc_arg_as_f32(&args[0])?;
    let y = osc_arg_as_f32(&args[1])?;
    let z = osc_arg_as_f32(&args[2])?;
    let rx = args.get(3).and_then(osc_arg_as_f32).unwrap_or(0.0);
    let ry = args.get(4).and_then(osc_arg_as_f32).unwrap_or(0.0);
    let rz = args.get(5).and_then(osc_arg_as_f32).unwrap_or(0.0);

    if ![x, y, z, rx, ry, rz].into_iter().all(f32::is_finite) {
        return None;
    }

    Some(Pose {
        x,
        y,
        z,
        rx,
        ry,
        rz,
    })
}

fn osc_arg_as_f32(arg: &OscType) -> Option<f32> {
    match arg {
        OscType::Float(v) => Some(*v),
        OscType::Double(v) => Some(*v as f32),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::sync::mpsc;

    fn allocate_free_loopback_port() -> u16 {
        let sock = std::net::UdpSocket::bind("127.0.0.1:0").expect("bind ephemeral");
        sock.local_addr().expect("local addr").port()
    }

    fn encode_pose(x: f32, y: f32, z: f32, ry: f32) -> Vec<u8> {
        encode_osc_message(
            OSC_ADDR_CAMERA_POSE,
            vec![
                OscType::Float(x),
                OscType::Float(y),
                OscType::Float(z),
                OscType::Float(0.0),
                OscType::Float(ry),
                OscType::Float(0.0),
            ],
        )
        .expect("encode pose")
    }

    #[test]
    fn allows_only_loopback_hosts_and_normalizes_localhost() {
        let v4 = validate_osc_config(OscConfig {
            host: " 127.0.0.1 ".to_string(),
            recv_port: 9001,
        })
        .expect("127.0.0.1 は許可されるべき");
        assert_eq!(v4.host, "127.0.0.1");

        let lh = validate_osc_config(OscConfig {
            host: "LOCALHOST".to_string(),
            recv_port: 9001,
        })
        .expect("localhost は 127.0.0.1 へ正規化されるべき");
        assert_eq!(lh.host, "127.0.0.1");

        let v6 = validate_osc_config(OscConfig {
            host: "[::1]".to_string(),
            recv_port: 9001,
        })
        .expect("::1 は許可されるべき");
        assert_eq!(v6.host, "::1");
        assert_eq!(format_socket_addr(&v6.host, v6.recv_port), "[::1]:9001");
    }

    #[test]
    fn rejects_non_loopback_or_invalid_port() {
        for bad in [
            "0.0.0.0",
            "::",
            "192.168.1.10",
            "10.0.0.1",
            "8.8.8.8",
            "example.com",
            "",
        ] {
            assert!(
                validate_osc_config(OscConfig {
                    host: bad.to_string(),
                    recv_port: 9001,
                })
                .is_err(),
                "非ループバックホスト '{bad}' は拒否されるべき"
            );
        }
        assert!(
            validate_osc_config(OscConfig {
                host: "127.0.0.1".to_string(),
                recv_port: 0,
            })
            .is_err()
        );
    }

    #[test]
    fn extracts_valid_pose_and_rejects_non_finite_values() {
        let packet = OscPacket::Message(OscMessage {
            addr: OSC_ADDR_CAMERA_POSE.to_string(),
            args: vec![
                OscType::Float(10.5),
                OscType::Float(2.0),
                OscType::Float(-30.25),
                OscType::Float(0.0),
                OscType::Float(90.0),
                OscType::Float(0.0),
            ],
        });
        let pose = extract_pose_from_packet(&packet).expect("valid pose");
        assert_eq!(pose.x, 10.5);
        assert_eq!(pose.z, -30.25);
        assert_eq!(pose.ry, 90.0);

        let bad_packet = OscPacket::Message(OscMessage {
            addr: OSC_ADDR_CAMERA_POSE.to_string(),
            args: vec![
                OscType::Float(f32::NAN),
                OscType::Float(0.0),
                OscType::Float(0.0),
            ],
        });
        assert!(extract_pose_from_packet(&bad_packet).is_none());
    }

    #[test]
    fn parses_relay_control_messages_and_ignores_non_control_packets() {
        assert_eq!(
            parse_relay_control(&encode_sub(42, "machirun-driver").expect("sub")),
            Some(RelayControl::Sub {
                nonce: 42,
                app_id: "machirun-driver".to_string()
            })
        );
        assert_eq!(
            parse_relay_control(&encode_ack(42, 9001).expect("ack")),
            Some(RelayControl::Ack {
                nonce: 42,
                leader_port: 9001
            })
        );
        assert_eq!(
            parse_relay_control(&encode_unsub("machirun-explorer").expect("unsub")),
            Some(RelayControl::Unsub {
                app_id: "machirun-explorer".to_string()
            })
        );
        assert_eq!(
            parse_relay_control(&encode_yield(9001).expect("yield")),
            Some(RelayControl::Yield { leader_port: 9001 })
        );
        assert_eq!(parse_relay_control(&encode_pose(1.0, 2.0, 3.0, 0.0)), None);
    }

    #[tokio::test]
    async fn relays_pose_to_leader_and_follower_and_promotes_after_yield() {
        let port = allocate_free_loopback_port();
        let config = OscConfig {
            host: "127.0.0.1".to_string(),
            recv_port: port,
        };
        let (leader_tx, mut leader_rx) = mpsc::unbounded_channel();
        let (follower_tx, mut follower_rx) = mpsc::unbounded_channel();
        let (role_tx, mut role_rx) = mpsc::unbounded_channel();

        let leader = spawn_osc_listener_with_options(
            &config,
            "machirun-driver",
            Arc::new(Mutex::new(None)),
            Arc::new(Mutex::new(None)),
            move |ev| {
                let _ = leader_tx.send(ev.pose);
            },
            |_| {},
        )
        .await
        .expect("leader start");
        assert_eq!(leader.initial_role, OscRelayRole::Leader);

        let follower = spawn_osc_listener_with_options(
            &config,
            DEFAULT_APP_ID,
            Arc::new(Mutex::new(None)),
            Arc::new(Mutex::new(None)),
            move |ev| {
                let _ = follower_tx.send(ev.pose);
            },
            move |role| {
                let _ = role_tx.send(role);
            },
        )
        .await
        .expect("follower start");
        assert_eq!(follower.initial_role, OscRelayRole::Follower);

        let sender = UdpSocket::bind("127.0.0.1:0").await.expect("sender");
        let target: SocketAddr = format!("127.0.0.1:{port}").parse().expect("target");
        sender
            .send_to(&encode_pose(12.0, 3.0, -4.0, 90.0), target)
            .await
            .expect("send first");

        let p_leader = tokio::time::timeout(Duration::from_secs(2), leader_rx.recv())
            .await
            .expect("leader timeout")
            .expect("leader pose");
        let p_follower = tokio::time::timeout(Duration::from_secs(2), follower_rx.recv())
            .await
            .expect("follower timeout")
            .expect("follower pose");
        assert_eq!(p_leader.x, 12.0);
        assert_eq!(p_follower.x, 12.0);
        assert_eq!(p_follower.z, -4.0);

        // Leader 停止で yield 受信 → Follower が自動で Leader へ昇格すること
        leader.running.stop().await;
        let promoted_role = tokio::time::timeout(Duration::from_secs(2), role_rx.recv())
            .await
            .expect("role timeout")
            .expect("promoted role");
        assert_eq!(promoted_role, OscRelayRole::Leader);

        // UI_EMIT_INTERVAL を超えてから再送信し、昇格後の Leader が直接受信できることを確認
        tokio::time::sleep(Duration::from_millis(120)).await;
        sender
            .send_to(&encode_pose(55.0, 1.0, 22.0, 180.0), target)
            .await
            .expect("send second");
        let p_after = tokio::time::timeout(Duration::from_secs(2), follower_rx.recv())
            .await
            .expect("after promote timeout")
            .expect("after promote pose");
        assert_eq!(p_after.x, 55.0);
        assert_eq!(p_after.z, 22.0);

        // 昇格後 Leader に対して 3 台目の Follower が参加できることも確認
        let (third_tx, mut third_rx) = mpsc::unbounded_channel();
        let third = spawn_osc_listener_with_options(
            &config,
            "machirun-explorer",
            Arc::new(Mutex::new(None)),
            Arc::new(Mutex::new(None)),
            move |ev| {
                let _ = third_tx.send(ev.pose);
            },
            |_| {},
        )
        .await
        .expect("third follower start");
        assert_eq!(third.initial_role, OscRelayRole::Follower);

        tokio::time::sleep(Duration::from_millis(120)).await;
        sender
            .send_to(&encode_pose(77.0, 0.0, 88.0, 0.0), target)
            .await
            .expect("send third");
        let p_third = tokio::time::timeout(Duration::from_secs(2), third_rx.recv())
            .await
            .expect("third timeout")
            .expect("third pose");
        assert_eq!(p_third.x, 77.0);

        third.running.stop().await;
        follower.running.stop().await;
    }

    #[tokio::test]
    async fn returns_conflict_error_when_port_is_occupied_by_foreign_app() {
        let foreign = UdpSocket::bind("127.0.0.1:0").await.expect("foreign bind");
        let port = foreign.local_addr().expect("foreign addr").port();
        let config = OscConfig {
            host: "127.0.0.1".to_string(),
            recv_port: port,
        };

        let result = spawn_osc_listener_with_options(
            &config,
            DEFAULT_APP_ID,
            Arc::new(Mutex::new(None)),
            Arc::new(Mutex::new(None)),
            |_| {},
            |_| {},
        )
        .await;
        let Err(err) = result else {
            panic!("非 Machirun アプリ占有時はエラーを返すべき");
        };
        assert!(is_port_conflict_error(&err), "unexpected error: {err}");
    }
}
