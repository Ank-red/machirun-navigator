//! ループバック OSC Leader/Follower 認証付きリレー実行ループ。

use super::osc_protocol::{
    DecodedOscDatagram, RelayControl, UI_EMIT_INTERVAL, decode_incoming_datagram,
    disable_udp_connreset, encode_ack, encode_sub, encode_unsub, encode_yield,
    ephemeral_loopback_addr, generate_session_nonce,
};
use crate::error::AppError;
use crate::models::osc::{OscPoseEvent, OscRelayRole, Pose};
use chrono::{DateTime, Utc};
use std::collections::HashMap;
use std::io::ErrorKind;
use std::net::{IpAddr, SocketAddr};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tokio::net::UdpSocket;
use tokio::sync::oneshot;

const MAX_SUBSCRIBERS: usize = 16;
const SUBSCRIBER_TTL: Duration = Duration::from_secs(6);
const SUBSCRIBER_SWEEP_INTERVAL: Duration = Duration::from_secs(2);
const SUB_RETRY_DELAY: Duration = Duration::from_millis(100);
const SUB_TOTAL_TIMEOUT: Duration = Duration::from_millis(250);
const HEARTBEAT_INTERVAL: Duration = Duration::from_secs(2);
const LEADER_TIMEOUT: Duration = Duration::from_secs(5);
const PROMOTE_RETRY_INTERVAL: Duration = Duration::from_millis(150);

#[derive(Debug, Clone)]
pub(crate) struct SubscriberEntry {
    app_id: String,
    nonce: i32,
    last_seen: Instant,
}

pub(crate) enum ActiveRelay {
    Leader {
        socket: UdpSocket,
        subscribers: HashMap<SocketAddr, SubscriberEntry>,
    },
    Follower {
        socket: UdpSocket,
        leader_addr: SocketAddr,
        session_nonce: i32,
        last_leader_seen: Instant,
    },
}

pub(crate) async fn try_subscribe_follower(
    ip: IpAddr,
    leader_addr: SocketAddr,
    app_id: &str,
) -> Result<(UdpSocket, i32), AppError> {
    let socket = UdpSocket::bind(ephemeral_loopback_addr(ip))
        .await
        .map_err(|err| AppError::Osc(format!("共有受信用ソケット確保失敗: {err}")))?;
    disable_udp_connreset(&socket);

    let session_nonce = generate_session_nonce();
    let sub_bytes = encode_sub(session_nonce, app_id)
        .map_err(|err| AppError::Osc(format!("購読要求の符号化に失敗しました: {err}")))?;
    let _ = socket.send_to(&sub_bytes, leader_addr).await;

    let started = Instant::now();
    let mut resent = false;
    let mut buf = [0u8; 2048];
    let expected_port = leader_addr.port();

    loop {
        let elapsed = started.elapsed();
        if elapsed >= SUB_TOTAL_TIMEOUT {
            return Err(AppError::Osc(format!(
                "ポート {leader_addr} は他のアプリケーションに使用されています（応答なし）"
            )));
        }
        let wait = if !resent && elapsed < SUB_RETRY_DELAY {
            SUB_RETRY_DELAY - elapsed
        } else {
            SUB_TOTAL_TIMEOUT - elapsed
        };

        match tokio::time::timeout(wait, socket.recv_from(&mut buf)).await {
            Ok(Ok((len, src))) if src == leader_addr => {
                if let Some(DecodedOscDatagram::Control(RelayControl::Ack { nonce, leader_port })) =
                    decode_incoming_datagram(&buf[..len])
                    && nonce == session_nonce
                    && leader_port == expected_port
                {
                    return Ok((socket, session_nonce));
                }
            }
            Ok(Ok(_)) => {}
            Ok(Err(err)) if err.kind() == ErrorKind::ConnectionReset => {}
            Ok(Err(_)) => {}
            Err(_) => {
                if !resent {
                    resent = true;
                    let _ = socket.send_to(&sub_bytes, leader_addr).await;
                }
            }
        }
    }
}

#[allow(clippy::too_many_arguments)]
pub(crate) async fn run_relay_loop<F, R>(
    mut active: ActiveRelay,
    bind_addr: SocketAddr,
    app_id: String,
    mut stop_rx: oneshot::Receiver<()>,
    latest_pose: Arc<Mutex<Option<Pose>>>,
    last_received_at: Arc<Mutex<Option<DateTime<Utc>>>>,
    on_pose: F,
    on_role: R,
) where
    F: Fn(OscPoseEvent),
    R: Fn(OscRelayRole),
{
    let mut buf = [0u8; 4096];
    let mut last_emitted: Option<Instant> = None;
    let mut sweep = tokio::time::interval(SUBSCRIBER_SWEEP_INTERVAL);
    sweep.tick().await;
    let mut heartbeat = tokio::time::interval(HEARTBEAT_INTERVAL);
    heartbeat.tick().await;
    let mut watchdog = tokio::time::interval(Duration::from_millis(500));
    watchdog.tick().await;
    let ip = bind_addr.ip();
    let leader_port = bind_addr.port();

    loop {
        match &mut active {
            ActiveRelay::Leader {
                socket,
                subscribers,
            } => {
                disable_udp_connreset(socket);
                tokio::select! {
                    _ = &mut stop_rx => {
                        let now = Instant::now();
                        subscribers.retain(|_, sub| now.duration_since(sub.last_seen) <= SUBSCRIBER_TTL);
                        for (&sub_addr, sub) in subscribers.iter() {
                            if let Ok(bytes) = encode_yield(leader_port, sub.nonce) {
                                let _ = socket.send_to(&bytes, sub_addr).await;
                            }
                        }
                        break;
                    }
                    _ = sweep.tick() => {
                        let now = Instant::now();
                        subscribers.retain(|_, sub| now.duration_since(sub.last_seen) <= SUBSCRIBER_TTL);
                    }
                    recv = socket.recv_from(&mut buf) => {
                        let (len, src) = match recv {
                            Ok(pair) => pair,
                            Err(err) if err.kind() == ErrorKind::ConnectionReset => continue,
                            Err(_) => continue,
                        };
                        let payload = &buf[..len];
                        let Some(decoded) = decode_incoming_datagram(payload) else {
                            continue;
                        };
                        match decoded {
                            DecodedOscDatagram::Control(ctrl) => {
                                if src.ip().is_loopback() {
                                    handle_leader_control(socket, leader_port, src, ctrl, subscribers).await;
                                }
                            }
                            DecodedOscDatagram::UserCamera {
                                latest_pose: pose,
                                sanitized_payload,
                            } => {
                                if let Some(p) = pose {
                                    record_and_emit_pose(p, &latest_pose, &last_received_at, &mut last_emitted, &on_pose);
                                }
                                let now = Instant::now();
                                subscribers.retain(|_, sub| now.duration_since(sub.last_seen) <= SUBSCRIBER_TTL);
                                let forward = sanitized_payload.as_deref().unwrap_or(payload);
                                for &sub_addr in subscribers.keys() {
                                    let _ = socket.send_to(forward, sub_addr).await;
                                }
                            }
                        }
                    }
                }
            }
            ActiveRelay::Follower {
                socket,
                leader_addr,
                session_nonce,
                last_leader_seen,
            } => {
                disable_udp_connreset(socket);
                let target_leader = *leader_addr;
                let expected_port = target_leader.port();
                let current_nonce = *session_nonce;
                let mut need_promote = false;
                tokio::select! {
                    _ = &mut stop_rx => {
                        if let Ok(unsub) = encode_unsub(current_nonce, &app_id) {
                            let _ = socket.send_to(&unsub, target_leader).await;
                        }
                        break;
                    }
                    _ = heartbeat.tick() => {
                        if let Ok(sub) = encode_sub(current_nonce, &app_id) {
                            let _ = socket.send_to(&sub, target_leader).await;
                        }
                    }
                    _ = watchdog.tick() => {
                        if last_leader_seen.elapsed() >= LEADER_TIMEOUT {
                            need_promote = true;
                        }
                    }
                    recv = socket.recv_from(&mut buf) => {
                        let (len, src) = match recv {
                            Ok(pair) => pair,
                            Err(err) if err.kind() == ErrorKind::ConnectionReset => continue,
                            Err(_) => continue,
                        };
                        if src != target_leader {
                            continue;
                        }
                        let Some(decoded) = decode_incoming_datagram(&buf[..len]) else {
                            continue;
                        };
                        match decoded {
                            DecodedOscDatagram::Control(RelayControl::Ack {
                                nonce,
                                leader_port: ack_port,
                            }) if nonce == current_nonce && ack_port == expected_port => {
                                *last_leader_seen = Instant::now();
                            }
                            DecodedOscDatagram::Control(RelayControl::Yield {
                                leader_port: yield_port,
                                nonce,
                            }) if yield_port == expected_port && nonce.is_none_or(|n| n == current_nonce) => {
                                need_promote = true;
                            }
                            DecodedOscDatagram::Control(_) => {}
                            DecodedOscDatagram::UserCamera {
                                latest_pose: pose, ..
                            } => {
                                *last_leader_seen = Instant::now();
                                if let Some(p) = pose {
                                    record_and_emit_pose(p, &latest_pose, &last_received_at, &mut last_emitted, &on_pose);
                                }
                            }
                        }
                    }
                }
                if need_promote {
                    let next = promote_or_resubscribe(ip, bind_addr, &app_id, &mut stop_rx).await;
                    match next {
                        Some((new_active, role)) => {
                            active = new_active;
                            on_role(role);
                        }
                        None => break,
                    }
                }
            }
        }
    }
}

async fn promote_or_resubscribe(
    ip: IpAddr,
    bind_addr: SocketAddr,
    app_id: &str,
    stop_rx: &mut oneshot::Receiver<()>,
) -> Option<(ActiveRelay, OscRelayRole)> {
    loop {
        if stop_rx.try_recv().is_ok() {
            return None;
        }
        match UdpSocket::bind(bind_addr).await {
            Ok(sock) => {
                return Some((
                    ActiveRelay::Leader {
                        socket: sock,
                        subscribers: HashMap::new(),
                    },
                    OscRelayRole::Leader,
                ));
            }
            Err(err) if err.kind() == ErrorKind::AddrInUse => {
                if let Ok((sub_sock, session_nonce)) =
                    try_subscribe_follower(ip, bind_addr, app_id).await
                {
                    return Some((
                        ActiveRelay::Follower {
                            socket: sub_sock,
                            leader_addr: bind_addr,
                            session_nonce,
                            last_leader_seen: Instant::now(),
                        },
                        OscRelayRole::Follower,
                    ));
                }
            }
            Err(_) => {}
        }
        tokio::select! {
            _ = &mut *stop_rx => return None,
            _ = tokio::time::sleep(PROMOTE_RETRY_INTERVAL) => {}
        }
    }
}

async fn handle_leader_control(
    leader_sock: &UdpSocket,
    leader_port: u16,
    src: SocketAddr,
    ctrl: RelayControl,
    subscribers: &mut HashMap<SocketAddr, SubscriberEntry>,
) {
    let now = Instant::now();
    subscribers.retain(|_, sub| now.duration_since(sub.last_seen) <= SUBSCRIBER_TTL);

    match ctrl {
        RelayControl::Sub { nonce, app_id } => {
            let can_update = subscribers
                .get(&src)
                .is_some_and(|existing| existing.nonce == nonce || existing.app_id == app_id);
            if can_update || subscribers.len() < MAX_SUBSCRIBERS {
                subscribers.insert(
                    src,
                    SubscriberEntry {
                        app_id,
                        nonce,
                        last_seen: now,
                    },
                );
                if let Ok(ack) = encode_ack(nonce, leader_port) {
                    let _ = leader_sock.send_to(&ack, src).await;
                }
            }
        }
        RelayControl::Unsub { nonce, app_id } => {
            subscribers.retain(|addr, sub| match nonce {
                Some(n) => !(*addr == src && sub.nonce == n && sub.app_id == app_id),
                None => !(*addr == src && sub.app_id == app_id),
            });
        }
        RelayControl::Ack { .. } | RelayControl::Yield { .. } | RelayControl::Other => {}
    }
}

fn record_and_emit_pose<F>(
    pose: Pose,
    latest_pose: &Arc<Mutex<Option<Pose>>>,
    last_received_at: &Arc<Mutex<Option<DateTime<Utc>>>>,
    last_emitted: &mut Option<Instant>,
    on_pose: &F,
) where
    F: Fn(OscPoseEvent),
{
    let received_at = Utc::now();
    if let Ok(mut guard) = latest_pose.lock() {
        *guard = Some(pose);
    }
    if let Ok(mut guard) = last_received_at.lock() {
        *guard = Some(received_at);
    }
    if last_emitted.is_none_or(|prev| prev.elapsed() >= UI_EMIT_INTERVAL) {
        *last_emitted = Some(Instant::now());
        on_pose(OscPoseEvent { pose, received_at });
    }
}
