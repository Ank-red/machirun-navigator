//! VR オーバーレイのパネル構築・Raw RGBA フレーム検証・未変更スキップ判定の単体テスト。

use super::*;
use toolkit_vr::PanelPlacement;

const DUMMY_1X1_PNG_BASE64: &str = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

fn pack_raw_rgba(width: u32, height: u32, rgba: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(MINIMAP_RAW_HEADER_BYTES + rgba.len());
    out.extend_from_slice(&width.to_le_bytes());
    out.extend_from_slice(&height.to_le_bytes());
    out.extend_from_slice(rgba);
    out
}

#[test]
fn builds_passive_route_panel_with_decoded_map_image() {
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
        map_png_base64: Some(DUMMY_1X1_PNG_BASE64.to_string()),
        map_caption: Some(" 進行方向が上 ".to_string()),
    };

    let panel = build_panel_for(&state, PanelPlacement::Wrist);
    assert_eq!(panel.title, "85 m 先 左折");
    assert_eq!(panel.subtitle, "熱凪温泉 ・ 残り 1.2 km（約 3 分）");
    assert_eq!(panel.accent_hex, "#0b57d0");
    assert!(panel.badges.is_empty());
    assert!(panel.buttons.is_empty());
    let image = panel.image.as_ref().expect("1x1 PNG should decode");
    assert_eq!(image.width, 1);
    assert_eq!(image.height, 1);
    assert_eq!(image.caption.as_deref(), Some("進行方向が上"));

    let png = VrOverlayManager::render_static_preview(&panel, &OverlayConfig::default())
        .expect("wrist static preview with map image should render");
    assert!(png.starts_with(b"\x89PNG\r\n\x1a\n"));
}

#[test]
fn formats_header_states_for_arrived_idle_and_waiting_osc() {
    let arrived = NavigatorVrPanelState {
        destination_label: "町林駅".to_string(),
        has_route: true,
        is_arrived: true,
        osc_connected: true,
        ..NavigatorVrPanelState::default()
    };
    let arrived_panel = build_panel_for(&arrived, PanelPlacement::Wrist);
    assert_eq!(arrived_panel.title, "目的地に到着しました");
    assert_eq!(arrived_panel.subtitle, "町林駅");
    assert!(arrived_panel.buttons.is_empty());

    let idle_connected = NavigatorVrPanelState {
        osc_connected: true,
        travel_mode: "walking".to_string(),
        orientation_mode: "heading-up".to_string(),
        ..NavigatorVrPanelState::default()
    };
    let idle_panel = build_panel_for(&idle_connected, PanelPlacement::HeadLocked);
    assert_eq!(idle_panel.title, "現在地マップ");
    assert_eq!(idle_panel.subtitle, "徒歩 ・ 進行方向が上");
    assert!(idle_panel.buttons.is_empty());

    let waiting = NavigatorVrPanelState::default();
    let waiting_panel = build_panel_for(&waiting, PanelPlacement::HeadLocked);
    assert_eq!(waiting_panel.title, "VRChat 位置待機中");
    assert_eq!(
        waiting_panel.subtitle,
        "VRChat 現在地連携を開始してください"
    );
}

#[test]
fn falls_back_gracefully_on_invalid_base64_or_non_png_image() {
    let invalid_b64 = NavigatorVrPanelState {
        has_route: true,
        is_off_route: true,
        map_png_base64: Some("%%%not-base64%%%".to_string()),
        ..NavigatorVrPanelState::default()
    };
    let panel_b64 = build_panel_for(&invalid_b64, PanelPlacement::HeadLocked);
    assert!(panel_b64.image.is_none());
    assert!(panel_b64.buttons.is_empty());
    assert_eq!(panel_b64.footer_note.as_deref(), Some("ルート逸脱中"));

    let non_png = NavigatorVrPanelState {
        map_png_base64: Some(BASE64_STANDARD.encode(b"not a png image")),
        ..NavigatorVrPanelState::default()
    };
    let panel_png = build_panel_for(&non_png, PanelPlacement::Wrist);
    assert!(panel_png.image.is_none());

    let dedup_caption = NavigatorVrPanelState {
        has_route: true,
        is_off_route: true,
        map_png_base64: Some(DUMMY_1X1_PNG_BASE64.to_string()),
        map_caption: Some("ルート逸脱中".to_string()),
        ..NavigatorVrPanelState::default()
    };
    let dedup_panel = build_panel_for(&dedup_caption, PanelPlacement::Wrist);
    assert_eq!(dedup_panel.footer_note.as_deref(), Some("ルート逸脱中"));
    assert!(
        dedup_panel
            .image
            .as_ref()
            .expect("1x1 PNG should decode")
            .caption
            .is_none()
    );

    let preview = VrOverlayManager::render_static_preview(&panel_b64, &OverlayConfig::default())
        .expect("fallback preview without image should render");
    assert!(preview.starts_with(b"\x89PNG\r\n\x1a\n"));
}

#[test]
fn renders_head_locked_preview_with_image_and_no_buttons() {
    let state = NavigatorVrPanelState {
        has_route: true,
        next_instruction: "120 m 先 右折".to_string(),
        destination_label: "市役所前".to_string(),
        remaining_distance_text: "800 m".to_string(),
        eta_text: "約 2 分".to_string(),
        map_png_base64: Some(format!("data:image/png;base64,{DUMMY_1X1_PNG_BASE64}")),
        ..NavigatorVrPanelState::default()
    };
    let cfg = OverlayConfig {
        placement: PanelPlacement::HeadLocked,
        ..OverlayConfig::default()
    };
    let panel = build_panel_for(&state, cfg.placement);
    assert!(panel.image.is_some());
    assert!(panel.buttons.is_empty());
    let png = VrOverlayManager::render_static_preview(&panel, &cfg)
        .expect("head-locked static preview should render");
    assert!(png.starts_with(b"\x89PNG\r\n\x1a\n"));
}

#[test]
fn validates_and_decodes_raw_rgba_minimap_frames() {
    let pixels = vec![
        255, 0, 0, 255, // red
        0, 255, 0, 255, // green
    ];
    let frame = pack_raw_rgba(2, 1, &pixels);
    let image = decode_minimap_raw_frame(&frame).expect("valid 2x1 raw frame should decode");
    assert_eq!(image.width, 2);
    assert_eq!(image.height, 1);
    assert_eq!(image.rgba, pixels);
    assert!(image.caption.is_none());

    // 8 バイト未満
    assert!(decode_minimap_raw_frame(&[1, 2, 3, 4]).is_err());
    // 幅または高さ 0
    assert!(decode_minimap_raw_frame(&pack_raw_rgba(0, 1, &[])).is_err());
    assert!(decode_minimap_raw_frame(&pack_raw_rgba(1, 0, &[])).is_err());
    // 上限 1024 超過
    assert!(decode_minimap_raw_frame(&pack_raw_rgba(1025, 1, &vec![0u8; 1025 * 4])).is_err());
    // 長さ不一致
    assert!(decode_minimap_raw_frame(&pack_raw_rgba(2, 2, &pixels)).is_err());
    assert!(decode_minimap_raw_frame(&pack_raw_rgba(1, 1, &pixels)).is_err());
}

#[test]
fn skips_unchanged_panel_updates_and_tracks_minimap_generation() {
    let mut svc = VrOverlayService::new();
    let initial_key = svc.current_panel_key();
    svc.last_sent_panel_key = Some(initial_key);

    // 同一パネル状態・同一世代番号なら更新スキップ
    assert!(svc.next_panel_key_if_changed().is_none());

    // Raw RGBA フレームを適用すると世代番号が進み更新対象になる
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

    // Base64 なしでもキャッシュ済み Raw RGBA がパネル・プレビューへ反映される
    let state = NavigatorVrPanelState {
        has_route: true,
        is_off_route: true,
        map_png_base64: None,
        map_caption: Some("ルート逸脱中".to_string()),
        ..NavigatorVrPanelState::default()
    };
    let _ = svc.apply_panel_state(state).expect("apply state");
    let after_state_key = svc
        .next_panel_key_if_changed()
        .expect("text change must trigger update");
    let spec = build_panel_for_with_image(
        &svc.panel_state,
        svc.config.placement,
        svc.minimap_image.as_ref(),
    );
    let img = spec.image.as_ref().expect("cached raw image should attach");
    assert_eq!(img.rgba, pixels);
    assert!(img.caption.is_none());
    let png = svc
        .render_preview_png(None)
        .expect("preview should render using cached raw image");
    assert!(png.starts_with(b"\x89PNG\r\n\x1a\n"));

    // 送信済みとして記録した後は、placement が変わるまでスキップ
    svc.last_sent_panel_key = Some(after_state_key);
    assert!(svc.next_panel_key_if_changed().is_none());
    svc.config.placement = PanelPlacement::HeadLocked;
    assert!(
        svc.next_panel_key_if_changed().is_some(),
        "placement change must trigger update"
    );
}
