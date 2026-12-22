//! VR オーバーレイのパッシブ表示パネル構築およびミニマップ画像デコード。

use base64::Engine;
use base64::engine::general_purpose::STANDARD as BASE64_STANDARD;
use toolkit_vr::{AppIdentity, PanelImage, PanelPlacement, PanelSpec};

use super::NavigatorVrPanelState;

/// Machirun Navigator 固有のアクセントカラー（テーマカラーと統一）
const NAVIGATOR_ACCENT_HEX: &str = "#0b57d0";

/// 受け入れる地図 PNG Base64 文字列の最大バイト長（4 MiB）
const MAX_MAP_BASE64_BYTES: usize = 4 * 1024 * 1024;

/// Data URL 接頭辞（混入時に安全に除去する）
const PNG_DATA_URL_PREFIX: &str = "data:image/png;base64,";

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

/// 手首表示向けのパッシブ VR ナビゲーションパネル定義を構築する
pub fn build_navigator_panel(panel: &NavigatorVrPanelState) -> PanelSpec {
    let (title, subtitle) = build_header_texts(panel);
    PanelSpec {
        title,
        subtitle,
        accent_hex: NAVIGATOR_ACCENT_HEX.to_string(),
        badges: Vec::new(),
        buttons: Vec::new(),
        footer_note: build_footer_note(panel),
        image: build_panel_image(panel),
    }
}

/// 視界固定表示向けのパッシブ VR ナビゲーションパネル定義を構築する
pub fn build_head_locked_panel(panel: &NavigatorVrPanelState) -> PanelSpec {
    build_navigator_panel(panel)
}

/// 移動モード文字列を日本語表示ラベルへ変換する
pub fn travel_mode_label(mode: &str) -> &'static str {
    match mode {
        "transit" => "交通機関",
        "walking" => "徒歩",
        _ => "自動車",
    }
}

/// 地図回転モード文字列を日本語表示ラベルへ変換する
fn orientation_mode_label(mode: &str) -> &'static str {
    match mode {
        "heading-up" => "進行方向が上",
        _ => "北が上",
    }
}

/// 状態に応じたヘッダータイトル・サブタイトルを組み立てる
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

/// 経路案内中のサブタイトル（目的地・残距離・予想時間）を整形する
fn format_route_subtitle(panel: &NavigatorVrPanelState) -> String {
    let dest = non_empty_or(&panel.destination_label, "目的地");
    let dist = trimmed_non_placeholder(&panel.remaining_distance_text);
    let eta = trimmed_non_placeholder(&panel.eta_text);
    match (dist, eta) {
        (Some(d), Some(e)) => format!("{dest} ・ 残り {d}（{e}）"),
        (Some(d), None) => format!("{dest} ・ 残り {d}"),
        (None, Some(e)) => format!("{dest} ・ {e}"),
        (None, None) => dest.to_string(),
    }
}

/// Base64 エンコード済み PNG 地図画像を `PanelImage` へデコードする
///
/// 不正な Base64 や PNG デコード失敗時はログ出力のうえ `None` へフォールバックし、
/// パネル全体の描画・更新は継続する。
fn build_panel_image(panel: &NavigatorVrPanelState) -> Option<PanelImage> {
    let raw = panel.map_png_base64.as_deref()?.trim();
    if raw.is_empty() {
        return None;
    }
    let payload = raw.strip_prefix(PNG_DATA_URL_PREFIX).unwrap_or(raw).trim();
    if payload.is_empty() {
        return None;
    }
    if payload.len() > MAX_MAP_BASE64_BYTES {
        log::warn!(
            "VR オーバーレイ地図 Base64 が上限 ({MAX_MAP_BASE64_BYTES} bytes) を超過したため省略します"
        );
        return None;
    }
    let bytes = match BASE64_STANDARD.decode(payload) {
        Ok(decoded) => decoded,
        Err(err) => {
            log::warn!("VR オーバーレイ地図 Base64 のデコードに失敗しました: {err}");
            return None;
        }
    };
    // ルート逸脱表示は下部 footer_note へ一本化し、地図上部キャプションとの重複を抑止する
    let caption = panel
        .map_caption
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty() && !(panel.is_off_route && *s == "ルート逸脱中"))
        .map(ToString::to_string);
    match PanelImage::from_png_bytes(&bytes, caption) {
        Ok(image) => Some(image),
        Err(err) => {
            log::warn!("VR オーバーレイ地図 PNG のデコードに失敗しました: {err}");
            None
        }
    }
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
