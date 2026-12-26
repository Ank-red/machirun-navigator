#![allow(clippy::unwrap_used, clippy::expect_used)]
//! VR オーバーレイのパネル構築・Raw RGBA 検証・IPC パス非受入・未変更スキップ判定の単体テスト。

use super::*;
use toolkit_vr::{MINIMAP_RAW_HEADER_BYTES, PanelPlacement};

fn pack_raw_rgba(width: u32, height: u32, rgba: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(MINIMAP_RAW_HEADER_BYTES + rgba.len());
    out.extend_from_slice(&width.to_le_bytes());
    out.extend_from_slice(&height.to_le_bytes());
    out.extend_from_slice(rgba);
    out
}

#[test]
fn builds_passive_route_panel_with_raw_minimap_image() {
    let state = NavigatorVrPanelState {
        next_instruction: "85 m 先 左折".to_string(),
        destination_label: "熱凪温泉".to_string(),
        remaining_distance_text: "1.2 km".to_string(),
        eta_text: "約 3 分".to_string(),
        travel_mode: "transit".to_string(),
        orientation_mode: "heading-up".to_string(),
        heading_deg: Some(45.0),
        heading_calibrated: true,
        speed_kmh: Some(32.0),
        osc_connected: true,
        has_route: true,
        can_reroute: true,
        is_off_route: false,
        is_arrived: false,
        map_caption: Some(" 進行方向が上 ".to_string()),
    };
    let image = PanelImage {
        width: 1,
        height: 1,
        rgba: vec![0, 120, 178, 255],
        caption: None,
    };

    let panel = build_panel_for_with_image(&state, PanelPlacement::Wrist, Some(&image));
    assert_eq!(panel.title, "85 m 先 左折");
    assert_eq!(panel.subtitle, "熱凪温泉 ・ 残り 1.2 km（約 3 分）");
    assert_eq!(panel.accent_hex, "#0078b2");
    assert_eq!(panel.badges.len(), 0);
    assert_eq!(panel.buttons.len(), 0);
    let attached = panel.image.as_ref().expect("raw image attached");
    assert_eq!(attached.width, 1);
    assert_eq!(attached.height, 1);
    assert_eq!(attached.caption.as_deref(), Some("進行方向が上"));

    let png = VrOverlayManager::render_static_preview(&panel, &OverlayConfig::default())
        .expect("wrist static preview with raw map image should render");
    assert!(png.starts_with(b"\x89PNG\r\n\x1a\n"));
}

#[test]
fn formats_header_states_and_deduplicates_off_route_caption() {
    let arrived = NavigatorVrPanelState {
        destination_label: "町林駅".to_string(),
        has_route: true,
        is_arrived: true,
        osc_connected: true,
        ..NavigatorVrPanelState::default()
    };
    let arrived_panel = build_panel_for_with_image(&arrived, PanelPlacement::Wrist, None);
    assert_eq!(arrived_panel.title, "目的地に到着しました");
    assert_eq!(arrived_panel.subtitle, "町林駅");

    let idle_connected = NavigatorVrPanelState {
        osc_connected: true,
        travel_mode: "walking".to_string(),
        orientation_mode: "heading-up".to_string(),
        ..NavigatorVrPanelState::default()
    };
    let idle_panel = build_panel_for_with_image(&idle_connected, PanelPlacement::HeadLocked, None);
    assert_eq!(idle_panel.title, "現在地マップ");
    assert_eq!(idle_panel.subtitle, "徒歩 ・ 進行方向が上");

    let waiting_panel = build_panel_for_with_image(
        &NavigatorVrPanelState::default(),
        PanelPlacement::HeadLocked,
        None,
    );
    assert_eq!(waiting_panel.title, "VRChat 位置待機中");

    let image = PanelImage {
        width: 1,
        height: 1,
        rgba: vec![255, 0, 0, 255],
        caption: None,
    };
    let dedup = NavigatorVrPanelState {
        has_route: true,
        is_off_route: true,
        map_caption: Some("ルート逸脱中".to_string()),
        ..NavigatorVrPanelState::default()
    };
    let dedup_panel = build_panel_for_with_image(&dedup, PanelPlacement::Wrist, Some(&image));
    assert_eq!(dedup_panel.footer_note.as_deref(), Some("ルート逸脱中"));
    assert!(dedup_panel.image.expect("image").caption.is_none());
}

#[test]
fn overlay_ui_config_ignores_native_path_fields_from_ipc() {
    let payload = serde_json::json!({
        "widthM": 99.0,
        "alpha": 0.01,
        "openvrDllPath": "C:\\evil\\openvr_api.dll",
        "fontPath": "C:\\evil\\font.ttf",
        "peerDir": "C:\\evil\\peers",
        "diagnosticsLogPath": "C:\\evil\\diag.jsonl"
    });
    let ui_cfg: OverlayUiConfig = serde_json::from_value(payload).expect("deserialize");
    let mut host = OverlayConfig {
        openvr_dll_path: Some("trusted.dll".to_string()),
        font_path: Some("trusted.ttf".to_string()),
        peer_dir: Some("trusted_dir".to_string()),
        diagnostics_log_path: Some("trusted.jsonl".to_string()),
        ..OverlayConfig::default()
    };
    host.apply_ui_config(ui_cfg);
    assert_eq!(host.openvr_dll_path.as_deref(), Some("trusted.dll"));
    assert_eq!(host.font_path.as_deref(), Some("trusted.ttf"));
    assert_eq!(host.peer_dir.as_deref(), Some("trusted_dir"));
    assert_eq!(host.diagnostics_log_path.as_deref(), Some("trusted.jsonl"));
    assert!((host.width_m - 1.0).abs() < f32::EPSILON);
    assert!((host.alpha - 0.1).abs() < f32::EPSILON);
}

#[test]
fn skips_unchanged_panel_updates_and_tracks_minimap_generation() {
    let mut svc = VrOverlayService::new();
    let initial_key = svc.current_panel_key();
    svc.last_sent_panel_key = Some(initial_key);
    assert!(svc.next_panel_key_if_changed().is_none());

    let pixels = vec![10, 20, 30, 255];
    let frame = pack_raw_rgba(1, 1, &pixels);
    let _ = svc
        .apply_minimap_raw_bytes(&frame)
        .expect("apply raw frame");
    assert_eq!(svc.minimap_generation, 1);

    let after_raw_key = svc
        .next_panel_key_if_changed()
        .expect("generation increment must trigger update");
    svc.last_sent_panel_key = Some(after_raw_key);
    assert!(svc.next_panel_key_if_changed().is_none());

    let invalid = pack_raw_rgba(1025, 1, &vec![0u8; 1025 * 4]);
    assert!(svc.apply_minimap_raw_bytes(&invalid).is_err());

    svc.config.placement = PanelPlacement::HeadLocked;
    assert!(svc.next_panel_key_if_changed().is_some());
}
