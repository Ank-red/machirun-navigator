#![allow(clippy::unwrap_used, clippy::expect_used)]
//! Navigator OSC 接続アダプタ（`toolkit-machirun` 委譲・単調非減少 ms 変換・競合分類・テレメトリ調停）の単体テスト。

use super::*;
use toolkit_machirun::{OscBindMode, Pose};

#[test]
fn validates_loopback_hosts_and_rejects_wildcard_bind() {
    let lh = validate_osc_config(OscConfig {
        mode: OscBindMode::Auto,
        host: "LOCALHOST".to_string(),
        recv_port: 9001,
    })
    .expect("localhost ok");
    assert_eq!(lh.mode, OscBindMode::Auto);
    assert_eq!(lh.host, "127.0.0.1");
    assert_eq!(lh.recv_port, 9001);

    assert!(
        validate_osc_config(OscConfig {
            mode: OscBindMode::Manual,
            host: "0.0.0.0".to_string(),
            recv_port: 9001,
        })
        .is_err()
    );
    assert!(
        validate_osc_config(OscConfig {
            mode: OscBindMode::Manual,
            host: "127.0.0.1".to_string(),
            recv_port: 0,
        })
        .is_err()
    );
}

#[test]
fn converts_pose_packet_and_classifies_port_conflict_error() {
    let packet = OscPosePacket {
        pose: Pose {
            x: 1.5,
            y: 2.0,
            z: 3.5,
            rx: 0.0,
            ry: 90.0,
            rz: 0.0,
        },
        received_at_ms: 1_700_000_000_123,
    };
    let ev = to_pose_event(packet);
    assert_eq!(ev.pose.x, 1.5);
    assert_eq!(ev.received_at_ms, 1_700_000_000_123);
    assert_eq!(ev.received_at.timestamp_millis(), 1_700_000_000_123);

    let (_conflict_err, is_conflict) =
        convert_spawn_error(OscRelayError::PortConflict("occupied".to_string()));
    assert!(is_conflict);

    let (_io_err, is_io_conflict) = convert_spawn_error(OscRelayError::Io("io".to_string()));
    assert!(!is_io_conflict);
}

#[tokio::test]
async fn spawns_and_stops_loopback_relay_and_tracks_telemetry_eligibility() {
    let sock = std::net::UdpSocket::bind("127.0.0.1:0").expect("bind ephemeral");
    let port = sock.local_addr().expect("local addr").port();
    drop(sock);

    let cfg = OscConfig {
        mode: OscBindMode::Manual,
        host: "127.0.0.1".to_string(),
        recv_port: port,
    };
    let state = OscState::with_config(cfg.clone());
    // OSC 停止中は opted_in=true でも送信オーナーを奪わないこと
    let stopped_ownership = state.sync_telemetry_ownership(true);
    assert_eq!(stopped_ownership.role, TelemetryOwnerRole::Disabled);

    let (handle, role, runtime) = spawn_osc_listener(
        &cfg,
        DEFAULT_APP_ID,
        state.shared_pose_state(),
        |_| {},
        |_| {},
    )
    .await
    .expect("spawn ok");
    assert_eq!(role, OscRelayRole::Leader);
    assert_eq!(runtime.bound_port, port);
    state.set_running(cfg, handle, role, runtime);
    assert!(state.status().is_listening);
    assert_eq!(state.status().bound_port, Some(port));

    let running = state.take_running().expect("handle present");
    running.stop().await;
    state.leave_telemetry();
    assert!(!state.status().is_listening);
    assert_eq!(state.status().bound_port, None);
    assert_eq!(state.status().relay_role, OscRelayRole::Stopped);
}
