//! VR オーバーレイのパッシブ表示パネル構築、Raw RGBA 検証、および未変更判定キー生成。

use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};

use base64::Engine;
use base64::engine::general_purpose::STANDARD as BASE64_STANDARD;
use toolkit_vr::{AppIdentity, PanelImage, PanelPlacement, PanelSpec};

use super::NavigatorVrPanelState;

/// Machirun Navigator 固有のアクセントカラー（テーマカラーと統一）
const NAVIGATOR_ACCENT_HEX: &str = "#0b57d0";

/// 受け入れる地図 PNG Base64 文字列の最大バイト長（4 MiB）
const MAX_MAP_BASE64_BYTES: usize = 4 * 1024 * 1024;

/// Raw RGBA フレームの先頭寸法ヘッダ長（width: u32 LE, height: u32 LE）
pub const MINIMAP_RAW_HEADER_BYTES: usize = 8;

/// Data URL 接頭辞（混入時に安全に除去する）
const PNG_DATA_URL_PREFIX: &str = "data:image/png;base64,";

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
    /// 互換 Base64 PNG を使用している場合のハッシュ値
    pub legacy_base64_hash: Option<u64>,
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

/// Raw RGBA バイナリフレーム（先頭 8 バイト `[width: u32 LE, height: u32 LE]` + RGBA）を検証・構築する
pub fn decode_minimap_raw_frame(bytes: &[u8]) -> Result<PanelImage, String> {
    if bytes.len() < MINIMAP_RAW_HEADER_BYTES {
        return Err(format!(
            "VR ミニマップ Raw フレームが短すぎます (actual={}, min={MINIMAP_RAW_HEADER_BYTES})",
            bytes.len()
        ));
    }

    let width = u32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]);
    let height = u32::from_le_bytes([bytes[4], bytes[5], bytes[6], bytes[7]]);
    if width == 0
        || height == 0
        || width > PanelImage::MAX_DIMENSION
        || height > PanelImage::MAX_DIMENSION
    {
        return Err(format!(
            "VR ミニマップ寸法が許可範囲 (1..={}) 外です: {width}x{height}",
            PanelImage::MAX_DIMENSION
        ));
    }

    let expected_len = (width as usize)
        .checked_mul(height as usize)
        .and_then(|pixels| pixels.checked_mul(4))
        .ok_or_else(|| "VR ミニマップのバッファ長計算がオーバーフローしました".to_string())?;
    let payload = &bytes[MINIMAP_RAW_HEADER_BYTES..];
    if payload.len() != expected_len {
        return Err(format!(
            "VR ミニマップ RGBA バイト長が寸法と一致しません (actual={}, expected={expected_len})",
            payload.len()
        ));
    }

    Ok(PanelImage {
        width,
        height,
        rgba: payload.to_vec(),
        caption: None,
    })
}

/// パネル再送の要否判定に使う軽量キー（テキスト・配置・世代番号）を生成する
pub fn build_panel_sent_key(
    panel: &NavigatorVrPanelState,
    placement: PanelPlacement,
    minimap_generation: u64,
    has_minimap_image: bool,
) -> SentPanelKey {
    let (title, subtitle) = build_header_texts(panel);
    let legacy_base64_hash = panel
        .map_png_base64
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(hash_str);
    SentPanelKey {
        placement,
        title,
        subtitle,
        footer_note: build_footer_note(panel),
        image_caption: resolve_panel_caption(panel),
        minimap_generation,
        has_minimap_image,
        legacy_base64_hash,
    }
}

/// 置き方に応じた VR パネル定義を構築する（互換 Base64 のみ使用）
#[cfg(test)]
pub fn build_panel_for(panel: &NavigatorVrPanelState, placement: PanelPlacement) -> PanelSpec {
    build_panel_for_with_image(panel, placement, None)
}

/// 置き方とキャッシュ済み Raw RGBA ミニマップ画像を用いて VR パネル定義を構築する
pub fn build_panel_for_with_image(
    panel: &NavigatorVrPanelState,
    placement: PanelPlacement,
    cached_minimap: Option<&PanelImage>,
) -> PanelSpec {
    let (title, subtitle) = build_header_texts(panel);
    let _ = placement;
    PanelSpec {
        title,
        subtitle,
        accent_hex: NAVIGATOR_ACCENT_HEX.to_string(),
        badges: Vec::new(),
        buttons: Vec::new(),
        footer_note: build_footer_note(panel),
        image: build_panel_image(panel, cached_minimap),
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

/// 地図上部キャプションを整形する（ルート逸脱表示の重複を抑止）
fn resolve_panel_caption(panel: &NavigatorVrPanelState) -> Option<String> {
    panel
        .map_caption
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty() && !(panel.is_off_route && *s == "ルート逸脱中"))
        .map(ToString::to_string)
}

/// 互換 Base64 PNG またはキャッシュ済み Raw RGBA ミニマップから `PanelImage` を構築する
fn build_panel_image(
    panel: &NavigatorVrPanelState,
    cached_minimap: Option<&PanelImage>,
) -> Option<PanelImage> {
    let caption = resolve_panel_caption(panel);
    if let Some(raw) = panel
        .map_png_base64
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        return decode_legacy_png_base64(raw, caption);
    }

    let cached = cached_minimap?;
    Some(PanelImage {
        width: cached.width,
        height: cached.height,
        rgba: cached.rgba.clone(),
        caption,
    })
}

/// Base64 エンコード済み PNG 地図画像を `PanelImage` へデコードする（互換経路）
fn decode_legacy_png_base64(raw: &str, caption: Option<String>) -> Option<PanelImage> {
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

fn hash_str(value: &str) -> u64 {
    let mut hasher = DefaultHasher::new();
    value.hash(&mut hasher);
    hasher.finish()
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
