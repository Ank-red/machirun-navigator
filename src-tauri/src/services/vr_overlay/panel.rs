//! VR オーバーレイのパッシブ表示パネル構築および未変更判定キー生成（Raw RGBA 一本化）。

use toolkit_vr::{AppIdentity, PanelImage, PanelPlacement, PanelSpec};

use super::NavigatorVrPanelState;

/// Machirun Navigator 固有のアクセントカラー（テーマカラーと統一）
const NAVIGATOR_ACCENT_HEX: &str = "#0078b2";

/// 送信済みパネル状態の差分比較キー（RGBA バッファ本体の比較を回避し世代番号で判定する）
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SentPanelKey {
    /// 配置方式（手首 / 視界固定）
    pub placement: PanelPlacement,
    /// ヘッダータイトル文字列
    pub title: String,
    /// ヘッダーサブタイトル文字列
    pub subtitle: String,
    /// フッター補足文字列
    pub footer_note: Option<String>,
    /// 画像上部キャプション文字列
    pub image_caption: Option<String>,
    /// Raw RGBA キャッシュの世代番号
    pub minimap_generation: u64,
    /// Raw RGBA キャッシュを保持しているか
    pub has_minimap_image: bool,
}

/// Machirun Navigator 固有のアプリ識別情報
pub fn navigator_identity() -> AppIdentity {
    AppIdentity {
        app_id: "machirun-navigator".to_string(),
        display_name: "Machirun Navigator".to_string(),
        short_label: "Navigator".to_string(),
        accent_hex: NAVIGATOR_ACCENT_HEX.to_string(),
    }
}

/// パネル再送の要否判定に使う軽量キー（テキスト・配置・世代番号）を生成する
pub fn build_panel_sent_key(
    panel: &NavigatorVrPanelState,
    placement: PanelPlacement,
    minimap_generation: u64,
    has_minimap_image: bool,
) -> SentPanelKey {
    let (title, subtitle) = build_header_texts(panel);
    SentPanelKey {
        placement,
        title,
        subtitle,
        footer_note: build_footer_note(panel),
        image_caption: resolve_panel_caption(panel),
        minimap_generation,
        has_minimap_image,
    }
}

/// 置き方とキャッシュ済み Raw RGBA ミニマップ画像を用いて VR パネル定義を構築する
pub fn build_panel_for_with_image(
    panel: &NavigatorVrPanelState,
    placement: PanelPlacement,
    cached_minimap: Option<&PanelImage>,
) -> PanelSpec {
    let (title, subtitle) = build_header_texts(panel);
    let _ = placement;
    let caption = resolve_panel_caption(panel);
    let image = cached_minimap.map(|cached| PanelImage {
        width: cached.width,
        height: cached.height,
        rgba: cached.rgba.clone(),
        caption,
    });
    PanelSpec {
        title,
        subtitle,
        accent_hex: NAVIGATOR_ACCENT_HEX.to_string(),
        badges: Vec::new(),
        buttons: Vec::new(),
        footer_note: build_footer_note(panel),
        image,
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

fn orientation_mode_label(mode: &str) -> &'static str {
    match mode {
        "heading-up" => "進行方向が上",
        _ => "北が上",
    }
}

fn build_header_texts(panel: &NavigatorVrPanelState) -> (String, String) {
    if panel.is_arrived {
        return (
            "目的地に到着しました".to_string(),
            non_empty_or(&panel.destination_label, "目的地").to_string(),
        );
    }
    if panel.has_route {
        let title = non_empty_or(&panel.next_instruction, "経路に沿って進行").to_string();
        let subtitle = format_route_subtitle(panel);
        return (title, subtitle);
    }
    if panel.osc_connected {
        let subtitle = format!(
            "{} ・ {}",
            travel_mode_label(&panel.travel_mode),
            orientation_mode_label(&panel.orientation_mode)
        );
        return ("現在地マップ".to_string(), subtitle);
    }
    (
        "VRChat 位置待機中".to_string(),
        "VRChat 現在地連携を開始してください".to_string(),
    )
}

fn format_route_subtitle(panel: &NavigatorVrPanelState) -> String {
    let destination = non_empty_or(&panel.destination_label, "目的地");
    let distance = trimmed_non_placeholder(&panel.remaining_distance_text);
    let eta = trimmed_non_placeholder(&panel.eta_text);
    match (distance, eta) {
        (Some(d), Some(e)) => format!("{destination} ・ 残り {d}（{e}）"),
        (Some(d), None) => format!("{destination} ・ 残り {d}"),
        (None, Some(e)) => format!("{destination} ・ {e}"),
        (None, None) => destination.to_string(),
    }
}

fn resolve_panel_caption(panel: &NavigatorVrPanelState) -> Option<String> {
    panel
        .map_caption
        .as_deref()
        .map(str::trim)
        .filter(|s| !(s.is_empty() || panel.is_off_route && *s == "ルート逸脱中"))
        .map(ToString::to_string)
}

fn build_footer_note(panel: &NavigatorVrPanelState) -> Option<String> {
    if panel.is_off_route {
        Some("ルート逸脱中".to_string())
    } else if panel.is_arrived {
        Some("目的地付近に到達".to_string())
    } else if panel.heading_calibrated {
        Some("方位自動補正済み".to_string())
    } else {
        None
    }
}

fn trimmed_non_placeholder(value: &str) -> Option<&str> {
    let trimmed = value.trim();
    if trimmed.is_empty() || trimmed == "--" {
        None
    } else {
        Some(trimmed)
    }
}

fn non_empty_or<'a>(value: &'a str, fallback: &'a str) -> &'a str {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        fallback
    } else {
        trimmed
    }
}
