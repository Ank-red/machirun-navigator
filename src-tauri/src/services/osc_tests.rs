//! Navigator ループバック OSC 共存リレー・30Hz 通知・送信元認証・不要トラフィック遮断テスト。

use super::*;
use crate::services::osc_protocol::{
    DecodedOscDatagram, RelayControl, decode_incoming_datagram, encode_osc_message, encode_sub,
    encode_unsub, encode_yield,
};
use rosc::OscType;
use std::time::Duration;
use tokio::sync::mpsc;

fn allocate_free_port() -> u16 {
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
fn validates_loopback_hosts_and_filters_avatar_packets() {
    let lh = validate_osc_config(OscConfig {
        host: "LOCALHOST".to_string(),
        recv_port: 9001,
    })
    .expect("localhost ok");
    assert_eq!(lh.host, "127.0.0.1");
    assert!(
        validate_osc_config(OscConfig {
            host: "0.0.0.0".to_string(),
            recv_port: 9001,
        })
        .is_err()
    );
    let avatar = encode_osc_message("/avatar/parameters/Speed", vec![OscType::Float(3.0)]).unwrap();
    assert!(decode_incoming_datagram(&avatar).is_none());
    let unsub = encode_unsub(999, "machirun-navigator").unwrap();
    assert_eq!(
        decode_incoming_datagram(&unsub),
        Some(DecodedOscDatagram::Control(RelayControl::Unsub {
            nonce: Some(999),
            app_id: "machirun-navigator".to_string(),
        }))
    );
    assert!(matches!(
        decode_incoming_datagram(&encode_yield(9001, 42).unwrap()),
        Some(DecodedOscDatagram::Control(RelayControl::Yield {
            leader_port: 9001,
            nonce: Some(42),
        }))
    ));

    // 混在バンドルでは /avatar/parameters/* を除去して /usercamera/* のみ抽出再符号化される
    let mixed = rosc::encoder::encode(&rosc::OscPacket::Bundle(rosc::OscBundle {
        timetag: rosc::OscTime {
            seconds: 0,
            fractional: 1,
        },
        content: vec![
            rosc::OscPacket::Message(rosc::OscMessage {
                addr: "/avatar/parameters/VelocityZ".to_string(),
                args: vec![OscType::Float(9.5)],
            }),
            rosc::OscPacket::Message(rosc::OscMessage {
                addr: OSC_ADDR_CAMERA_POSE.to_string(),
                args: vec![
                    OscType::Float(4.0),
                    OscType::Float(5.0),
                    OscType::Float(6.0),
                    OscType::Float(0.0),
                    OscType::Float(180.0),
                    OscType::Float(0.0),
                ],
            }),
        ],
    }))
    .unwrap();
    match decode_incoming_datagram(&mixed) {
        Some(DecodedOscDatagram::UserCamera {
            latest_pose: Some(p),
            sanitized_payload: Some(bytes),
        }) => {
            assert_eq!(p.x, 4.0);
            let (_, reparsed) = rosc::decoder::decode_udp(&bytes).unwrap();
            let rosc::OscPacket::Bundle(b) = reparsed else {
                panic!("bundle expected");
            };
            assert_eq!(b.content.len(), 1);
            match &b.content[0] {
                rosc::OscPacket::Message(m) => assert_eq!(m.addr, OSC_ADDR_CAMERA_POSE),
                _ => panic!("message expected"),
            }
        }
        other => panic!("expected sanitized UserCamera, got {other:?}"),
    }
}

#[tokio::test]
async fn relays_pose_isolates_unsub_drops_avatar_and_promotes_on_yield() {
    let port = allocate_free_port();
    let cfg = OscConfig {
        host: "127.0.0.1".to_string(),
        recv_port: port,
    };
    let leader_addr = SocketAddr::from(([127, 0, 0, 1], port));
    let (leader_tx, mut leader_rx) = mpsc::unbounded_channel();
    let (follower_tx, mut follower_rx) = mpsc::unbounded_channel();
    let (role_tx, mut role_rx) = mpsc::unbounded_channel();

    let leader = spawn_osc_listener_with_options(
        &cfg,
        "machirun-navigator",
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
        &cfg,
        "machirun-follower",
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

    // 同一 app_id の 2 ソケットで Unsub 道連れ解除防止と /avatar/parameters/* 破棄を確認
    let sub1 = UdpSocket::bind("127.0.0.1:0").await.unwrap();
    let sub2 = UdpSocket::bind("127.0.0.1:0").await.unwrap();
    let mut buf = [0u8; 1024];
    sub1.send_to(&encode_sub(100, "dup-app").unwrap(), leader_addr)
        .await
        .unwrap();
    let (_, ack1_src) = tokio::time::timeout(Duration::from_millis(200), sub1.recv_from(&mut buf))
        .await
        .unwrap()
        .unwrap();
    assert_eq!(ack1_src, leader_addr);
    sub2.send_to(&encode_sub(200, "dup-app").unwrap(), leader_addr)
        .await
        .unwrap();
    let _ = tokio::time::timeout(Duration::from_millis(200), sub2.recv_from(&mut buf))
        .await
        .unwrap()
        .unwrap();
    sub1.send_to(&encode_unsub(100, "dup-app").unwrap(), leader_addr)
        .await
        .unwrap();
    sub1.send_to(&encode_unsub(200, "dup-app").unwrap(), leader_addr)
        .await
        .unwrap();
    tokio::time::sleep(Duration::from_millis(30)).await;

    let sender = UdpSocket::bind("127.0.0.1:0").await.unwrap();
    sender
        .send_to(
            &encode_osc_message("/avatar/parameters/Blink", vec![OscType::Bool(true)]).unwrap(),
            leader_addr,
        )
        .await
        .unwrap();
    assert!(
        tokio::time::timeout(Duration::from_millis(50), sub2.recv_from(&mut buf))
            .await
            .is_err()
    );

    sender
        .send_to(&encode_pose(12.0, 2.0, 34.0, 90.0), leader_addr)
        .await
        .unwrap();
    let lp = tokio::time::timeout(Duration::from_millis(300), leader_rx.recv())
        .await
        .unwrap()
        .unwrap();
    let fp = tokio::time::timeout(Duration::from_millis(300), follower_rx.recv())
        .await
        .unwrap()
        .unwrap();
    assert_eq!(lp.x, 12.0);
    assert_eq!(fp.z, 34.0);
    let (_, s2_src) = tokio::time::timeout(Duration::from_millis(200), sub2.recv_from(&mut buf))
        .await
        .unwrap()
        .unwrap();
    assert_eq!(s2_src, leader_addr);

    leader.running.stop().await;
    let promoted = tokio::time::timeout(Duration::from_millis(500), role_rx.recv())
        .await
        .unwrap()
        .unwrap();
    assert_eq!(promoted, OscRelayRole::Leader);
    follower.running.stop().await;
}
