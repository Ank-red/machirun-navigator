//! ローカルループバック限定の VRChat OSC 座標受信サービス。
//!
//! 外部ネットワークからの意図しないパケット受け入れや公開バインドを防ぐため、
//! `127.0.0.1` / `localhost` / `::1` のみバインドを許可する。

use crate::error::AppError;
use crate::models::osc::{OscConfig, OscPoseEvent, OscStatus, Pose};
use chrono::{DateTime, Utc};
use rosc::{OscPacket, OscType};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};
use tokio::net::UdpSocket;
use tokio::sync::oneshot;
use tokio::task::JoinHandle;

/// VRChat ユーザーカメラの座標・姿勢エンドポイント
pub const OSC_ADDR_CAMERA_POSE: &str = "/usercamera/Pose";

/// OSC 座標受信時にフロントエンドへ送出するイベント名
pub const EVENT_OSC_POSE: &str = "navigator://osc-pose";

/// フロントエンド UI 向けのリアルタイム座標通知最小間隔（最大 10Hz）
const UI_EMIT_INTERVAL: Duration = Duration::from_millis(100);

/// グローバル OSC 共有状態（終了時の安全解放にも対応）
static GLOBAL_OSC: OnceLock<Arc<OscState>> = OnceLock::new();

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
                latest_pose,
                last_received_at,
            },
        }
    }

    /// 稼働中ハンドルを取り出す
    pub fn take_running(&self) -> Option<OscRunning> {
        self.service.lock().ok()?.take_running()
    }

    /// 稼働中ハンドルと適用設定を保存する
    pub fn set_running(&self, config: OscConfig, running: OscRunning) {
        if let Ok(mut service) = self.service.lock() {
            service.set_running(config, running);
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

/// VRChat からの OSC 座標受信および設定状態を管理するサービス
pub struct OscService {
    config: OscConfig,
    running: Option<OscRunning>,
}

impl OscService {
    /// 既定設定（`127.0.0.1` / 受信 `9001`）でサービスを生成する
    pub fn new() -> Self {
        Self {
            config: OscConfig::default(),
            running: None,
        }
    }

    /// OSC 受信ループが稼働中かどうかを返す
    pub fn is_listening(&self) -> bool {
        self.running.as_ref().is_some_and(|r| !r.is_finished())
    }

    /// 稼働中ハンドルを取り出す
    pub fn take_running(&mut self) -> Option<OscRunning> {
        self.running.take()
    }

    /// 稼働中ハンドルと適用設定を登録する
    pub fn set_running(&mut self, config: OscConfig, running: OscRunning) {
        self.config = config;
        self.running = Some(running);
    }

    /// 現在の稼働ステータススナップショットを構築する
    pub fn status(
        &self,
        latest_pose: Option<Pose>,
        last_received_at: Option<DateTime<Utc>>,
    ) -> OscStatus {
        OscStatus {
            is_listening: self.is_listening(),
            host: self.config.host.clone(),
            recv_port: self.config.recv_port,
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

/// UDP ソケットをループバックへバインドして OSC 座標受信タスクを起動する
pub async fn spawn_osc_listener<F>(
    config: &OscConfig,
    latest_pose: Arc<Mutex<Option<Pose>>>,
    last_received_at: Arc<Mutex<Option<DateTime<Utc>>>>,
    on_pose: F,
) -> Result<OscRunning, AppError>
where
    F: Fn(OscPoseEvent) + Send + 'static,
{
    let validated = validate_osc_config(config.clone())?;
    let bind_addr = format_socket_addr(&validated.host, validated.recv_port);
    let socket = match UdpSocket::bind(&bind_addr).await {
        Ok(socket) => socket,
        Err(err) => {
            return Err(AppError::Osc(format!(
                "UDP ポート {bind_addr} のバインドに失敗しました: {err}"
            )));
        }
    };

    let (stop_tx, mut stop_rx) = oneshot::channel();
    let join_handle = tokio::spawn(async move {
        let mut buf = [0u8; 4096];
        let mut last_emitted: Option<Instant> = None;

        loop {
            tokio::select! {
                _ = &mut stop_rx => break,
                recv = socket.recv_from(&mut buf) => {
                    let Ok((len, _)) = recv else { continue };
                    let Ok((_, packet)) = rosc::decoder::decode_udp(&buf[..len]) else {
                        continue;
                    };

                    if let Some(pose) = extract_pose_from_packet(&packet) {
                        let received_at = Utc::now();
                        if let Ok(mut guard) = latest_pose.lock() {
                            *guard = Some(pose);
                        }
                        if let Ok(mut guard) = last_received_at.lock() {
                            *guard = Some(received_at);
                        }

                        let should_emit = last_emitted
                            .is_none_or(|prev| prev.elapsed() >= UI_EMIT_INTERVAL);
                        if should_emit {
                            last_emitted = Some(Instant::now());
                            on_pose(OscPoseEvent { pose, received_at });
                        }
                    }
                }
            }
        }
    });

    Ok(OscRunning {
        stop_tx,
        join_handle,
    })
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
    use rosc::OscMessage;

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
}
