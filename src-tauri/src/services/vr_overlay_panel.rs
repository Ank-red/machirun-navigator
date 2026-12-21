//! VR オーバーレイのパネルレイアウト・方位/速度バッジ・ボタン定義。

use super::{
    BTN_CYCLE_TRAVEL_MODE, BTN_REROUTE_OR_CLEAR, BTN_TOGGLE_HEADING_MODE, NavigatorVrPanelState,
};
use toolkit_vr::{
    AppIdentity, BadgeTone, ButtonStyle, OverlayButton, PanelPlacement, PanelSpec, StatusBadge,
};

/// Machirun Navigator 固有のアクセントカラー（テーマカラーと統一）
const NAVIGATOR_ACCENT_HEX: &str = "#0b57d0";

/// Machirun Navigator 固有のアプリ識別情報
pub fn navigator_identity() -> AppIdentity {
    AppIdentity {
        app_id: "machirun-navigator".to_string(),
        display_name: "Machirun Navigator".to_string(),
        short_label: "Navigator".to_string(),
        accent_hex: NAVIGATOR_ACCENT_HEX.to_string(),
    }
}

/// 置き方に応じた VR パネル定義を構築する
pub fn build_panel_for(panel: &NavigatorVrPanelState, placement: PanelPlacement) -> PanelSpec {
    match placement {
        PanelPlacement::Wrist => build_navigator_panel(panel),
        PanelPlacement::HeadLocked => build_head_locked_panel(panel),
    }
}

/// 左手首表示向けの VR ナビゲーションパネル定義を構築する
pub fn build_navigator_panel(panel: &NavigatorVrPanelState) -> PanelSpec {
    let title = if panel.next_instruction.trim().is_empty() {
        "案内待機中".to_string()
    } else {
        panel.next_instruction.trim().to_string()
    };
    let subtitle = if panel.destination_label.trim().is_empty() {
        "目的地未設定".to_string()
    } else {
        panel.destination_label.trim().to_string()
    };

    PanelSpec {
        title,
        subtitle,
        accent_hex: NAVIGATOR_ACCENT_HEX.to_string(),
        badges: build_status_badges(panel),
        buttons: build_action_buttons(panel),
        footer_note: build_footer_note(panel),
    }
}

/// 視界固定表示向けの VR ナビゲーションパネル定義を構築する
pub fn build_head_locked_panel(panel: &NavigatorVrPanelState) -> PanelSpec {
    build_navigator_panel(panel)
}

/// 残り距離/時間・移動モード・方位/速度・OSC 接続状態の 4 バッジを生成する
fn build_status_badges(panel: &NavigatorVrPanelState) -> Vec<StatusBadge> {
    let (remain_value, remain_tone) = if panel.is_arrived {
        ("到着".to_string(), BadgeTone::Success)
    } else if !panel.has_route {
        ("--".to_string(), BadgeTone::Neutral)
    } else {
        let dist = non_empty_or(&panel.remaining_distance_text, "--");
        let eta = non_empty_or(&panel.eta_text, "--");
        let tone = if panel.is_off_route {
            BadgeTone::Warning
        } else {
            BadgeTone::Info
        };
        (format!("{dist} / {eta}"), tone)
    };

    let mode_label = travel_mode_label(&panel.travel_mode);
    let heading_speed_value =
        format_heading_and_speed(panel.heading_deg, panel.heading_calibrated, panel.speed_kmh);
    let (osc_value, osc_tone) = if panel.osc_connected {
        ("接続中", BadgeTone::Success)
    } else {
        ("未接続", BadgeTone::Neutral)
    };

    vec![
        StatusBadge {
            label: "残り".to_string(),
            value: remain_value,
            tone: remain_tone,
        },
        StatusBadge {
            label: "モード".to_string(),
            value: mode_label.to_string(),
            tone: BadgeTone::Info,
        },
        StatusBadge {
            label: "方位・速度".to_string(),
            value: heading_speed_value,
            tone: if panel.heading_calibrated {
                BadgeTone::Success
            } else {
                BadgeTone::Neutral
            },
        },
        StatusBadge {
            label: "OSC".to_string(),
            value: osc_value.to_string(),
            tone: osc_tone,
        },
    ]
}

/// VR オーバーレイ側の操作ボタン 3 種を構築する
fn build_action_buttons(panel: &NavigatorVrPanelState) -> Vec<OverlayButton> {
    let is_heading_up = panel.orientation_mode == "heading-up";
    let heading_label = if is_heading_up {
        "北が上"
    } else {
        "進行方向が上"
    };

    let should_reroute = panel.is_off_route || (!panel.has_route && panel.can_reroute);
    let (reroute_label, reroute_style, reroute_enabled) = if should_reroute {
        ("再検索", ButtonStyle::Warning, panel.can_reroute)
    } else {
        ("案内終了", ButtonStyle::Secondary, panel.has_route)
    };

    vec![
        OverlayButton {
            id: BTN_TOGGLE_HEADING_MODE.to_string(),
            label: heading_label.to_string(),
            sub_label: None,
            style: ButtonStyle::Secondary,
            active: is_heading_up,
            enabled: true,
        },
        OverlayButton {
            id: BTN_CYCLE_TRAVEL_MODE.to_string(),
            label: travel_mode_label(&panel.travel_mode).to_string(),
            sub_label: None,
            style: ButtonStyle::Primary,
            active: false,
            enabled: true,
        },
        OverlayButton {
            id: BTN_REROUTE_OR_CLEAR.to_string(),
            label: reroute_label.to_string(),
            sub_label: None,
            style: reroute_style,
            active: false,
            enabled: reroute_enabled,
        },
    ]
}

fn build_footer_note(panel: &NavigatorVrPanelState) -> Option<String> {
    if panel.is_off_route {
        Some("ルート逸脱中（再検索できます）".to_string())
    } else if panel.is_arrived {
        Some("目的地付近に到達".to_string())
    } else if panel.heading_calibrated {
        Some("方位自動補正済み".to_string())
    } else {
        None
    }
}

/// 移動モード文字列を日本語表示ラベルへ変換する
pub fn travel_mode_label(mode: &str) -> &'static str {
    match mode {
        "transit" => "交通機関",
        "walking" => "徒歩",
        _ => "自動車",
    }
}

/// 進行方位（度）と速度（km/h）を短い表示文字列へ整形する
pub fn format_heading_and_speed(
    heading_deg: Option<f32>,
    heading_calibrated: bool,
    speed_kmh: Option<f32>,
) -> String {
    let heading_part = heading_deg.filter(|v| v.is_finite()).map(|deg| {
        let wrapped = deg.rem_euclid(360.0);
        let dir = compass_direction_ja(wrapped);
        let mark = if heading_calibrated { "*" } else { "" };
        format!("{dir} {}°{mark}", wrapped.round() as i32 % 360)
    });
    let speed_part = speed_kmh
        .filter(|v| v.is_finite() && *v >= 0.0)
        .map(|kmh| format!("{} km/h", kmh.round() as i32));

    match (heading_part, speed_part) {
        (Some(h), Some(s)) => format!("{h} / {s}"),
        (Some(h), None) => h,
        (None, Some(s)) => s,
        (None, None) => "--".to_string(),
    }
}

fn compass_direction_ja(deg: f32) -> &'static str {
    const DIRS: [&str; 8] = ["北", "北東", "東", "南東", "南", "南西", "西", "北西"];
    let idx = (((deg + 22.5) / 45.0).floor() as usize) % DIRS.len();
    DIRS[idx]
}

fn non_empty_or<'a>(value: &'a str, fallback: &'a str) -> &'a str {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        fallback
    } else {
        trimmed
    }
}
