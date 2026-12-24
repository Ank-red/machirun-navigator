//! Machirun Navigator 向け SteamVR / OpenVR オーバーレイ統合サービス。
//!
//! `toolkit-vr` の `OverlayUiConfig`・受動接続（`start_passive`）・`PanelImage::from_raw_le_frame` を用い、
//! パス非含有 IPC 境界とロック外ブロッキング実行でデッドロック・UI フリーズ・任意パス注入を防止する。

use base64::Engine;
use base64::engine::general_purpose::STANDARD as BASE64_STANDARD;
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use tauri::{AppHandle, Emitter};
use toolkit_vr::{
    OverlayConfig, OverlayEvent, OverlayRuntimeStatus, OverlayUiConfig, PanelImage,
    VrOverlayHandle, VrOverlayManager,
};

/// VR オーバーレイのランタイム状態更新イベント名
pub const EVENT_VR_OVERLAY_STATUS: &str = "navigator://vr-overlay-status";

/// VR 側操作で設定が変わった際のイベント名
pub const EVENT_VR_OVERLAY_CONFIG_CHANGED: &str = "navigator://vr-overlay-config-changed";

/// フロントエンドから同期されるナビゲーション VR パネル表示状態（Raw RGBA 一本化）
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct NavigatorVrPanelState {
    /// 次案内の指示文（タイトル）
    pub next_instruction: String,
    /// 目的地または路線名の補足（サブタイトル）
    pub destination_label: String,
    /// 残り距離の表示文字列（例: `"1.2 km"`）
    pub remaining_distance_text: String,
    /// 予想所要時間の表示文字列（例: `"約 3 分"`）
    pub eta_text: String,
    /// 移動モード（`"driving"` / `"transit"` / `"walking"`）
    pub travel_mode: String,
    /// 地図回転モード（`"north-up"` / `"heading-up"`）
    pub orientation_mode: String,
    /// 進行方位角（度、0〜360）
    pub heading_deg: Option<f32>,
    /// 進行方位の自動補正が確立済みか
    pub heading_calibrated: bool,
    /// 現在速度（km/h）
    pub speed_kmh: Option<f32>,
    /// OSC 接続中フラグ
    pub osc_connected: bool,
    /// 経路案内中か
    pub has_route: bool,
    /// 再検索が実行可能か
    pub can_reroute: bool,
    /// ルート逸脱中か
    pub is_off_route: bool,
    /// 目的地到着済みか
    pub is_arrived: bool,
    /// 地図画像上部に重ねる短いキャプション（任意）
    #[serde(default)]
    pub map_caption: Option<String>,
}

impl Default for NavigatorVrPanelState {
    fn default() -> Self {
        Self {
            next_instruction: "VRChat 位置待機中".to_string(),
            destination_label: "VRChat 現在地連携を開始してください".to_string(),
            remaining_distance_text: "--".to_string(),
            eta_text: "--".to_string(),
            travel_mode: "driving".to_string(),
            orientation_mode: "heading-up".to_string(),
            heading_deg: None,
            heading_calibrated: false,
            speed_kmh: None,
            osc_connected: false,
            has_route: false,
            can_reroute: false,
            is_off_route: false,
            is_arrived: false,
            map_caption: None,
        }
    }
}

#[path = "vr_overlay_panel.rs"]
mod panel;
pub use panel::*;

/// ワーカースレッドからの `StatusChanged` コールバックで `service()` ロックを取らないための状態フラグ
static DESIRED_RUNNING: AtomicBool = AtomicBool::new(false);

struct VrOverlayService {
    config: OverlayConfig,
    panel_state: NavigatorVrPanelState,
    minimap_image: Option<PanelImage>,
    minimap_generation: u64,
    last_sent_panel_key: Option<SentPanelKey>,
    handle: Option<Arc<VrOverlayHandle>>,
}

impl VrOverlayService {
    fn new() -> Self {
        Self {
            config: OverlayConfig::default(),
            panel_state: NavigatorVrPanelState::default(),
            minimap_image: None,
            minimap_generation: 0,
            last_sent_panel_key: None,
            handle: None,
        }
    }

    fn status(&self) -> OverlayRuntimeStatus {
        if let Some(handle) = &self.handle {
            return handle.status();
        }
        if DESIRED_RUNNING.load(Ordering::Acquire) {
            OverlayRuntimeStatus::waiting(&self.config)
        } else {
            OverlayRuntimeStatus::stopped(&self.config)
        }
    }

    fn take_handle(&mut self) -> Option<Arc<VrOverlayHandle>> {
        self.last_sent_panel_key = None;
        self.handle.take()
    }

    fn current_panel_key(&self) -> SentPanelKey {
        build_panel_sent_key(
            &self.panel_state,
            self.config.placement,
            self.minimap_generation,
            self.minimap_image.is_some(),
        )
    }

    fn next_panel_key_if_changed(&self) -> Option<SentPanelKey> {
        let key = self.current_panel_key();
        if self.last_sent_panel_key.as_ref() == Some(&key) {
            None
        } else {
            Some(key)
        }
    }

    fn update_panel_if_changed(&mut self) -> Result<bool, String> {
        let Some(handle) = self.handle.clone() else {
            return Ok(false);
        };
        let Some(key) = self.next_panel_key_if_changed() else {
            return Ok(false);
        };
        let spec = build_panel_for_with_image(
            &self.panel_state,
            self.config.placement,
            self.minimap_image.as_ref(),
        );
        handle.update_panel(spec).map_err(|e| e.to_string())?;
        self.last_sent_panel_key = Some(key);
        Ok(true)
    }

    fn apply_minimap_raw_bytes(&mut self, bytes: &[u8]) -> Result<bool, String> {
        let image = PanelImage::from_raw_le_frame(bytes, None).map_err(|e| e.to_string())?;
        self.minimap_image = Some(image);
        self.minimap_generation = self.minimap_generation.wrapping_add(1);
        self.update_panel_if_changed()
    }

    fn apply_panel_state(&mut self, panel: NavigatorVrPanelState) -> Result<bool, String> {
        self.panel_state = panel;
        self.update_panel_if_changed()
    }
}

static VR_OVERLAY_SERVICE: OnceLock<Mutex<VrOverlayService>> = OnceLock::new();

fn service() -> &'static Mutex<VrOverlayService> {
    VR_OVERLAY_SERVICE.get_or_init(|| Mutex::new(VrOverlayService::new()))
}

fn lock_service() -> Result<std::sync::MutexGuard<'static, VrOverlayService>, String> {
    service()
        .lock()
        .map_err(|_| "VR オーバーレイ状態のロック取得に失敗しました".to_string())
}

fn encode_png_data_url(png_bytes: &[u8]) -> String {
    format!(
        "data:image/png;base64,{}",
        BASE64_STANDARD.encode(png_bytes)
    )
}

/// 停止要求時に `service()` ロック外でハンドルを解放する
fn stop_handle_outside_lock(handle: Option<Arc<VrOverlayHandle>>) {
    if let Some(h) = handle {
        h.stop();
    }
}

/// アプリ終了・アップデート前に VR オーバーレイを安全に停止する
pub fn stop_internal() {
    DESIRED_RUNNING.store(false, Ordering::Release);
    let handle = service()
        .lock()
        .ok()
        .and_then(|mut guard| guard.take_handle());
    stop_handle_outside_lock(handle);
}

fn handle_overlay_event(app: &AppHandle, event: OverlayEvent) {
    match event {
        OverlayEvent::StatusChanged(status) => {
            // ロック順序逆転によるデッドロックを防ぐため AtomicBool のみを参照する
            if DESIRED_RUNNING.load(Ordering::Acquire) {
                let _ = app.emit(EVENT_VR_OVERLAY_STATUS, status);
            }
        }
        OverlayEvent::MountPresetChanged { preset } => {
            let app_clone = app.clone();
            tauri::async_runtime::spawn(async move {
                if let Ok(mut guard) = service().lock() {
                    guard.config.mount_preset = preset;
                    let ui_cfg = guard.config.to_ui_config();
                    drop(guard);
                    let _ = app_clone.emit(EVENT_VR_OVERLAY_CONFIG_CHANGED, ui_cfg);
                }
            });
        }
        OverlayEvent::CoexistenceModeChanged { mode } => {
            let app_clone = app.clone();
            tauri::async_runtime::spawn(async move {
                if let Ok(mut guard) = service().lock() {
                    guard.config.coexistence_mode = mode;
                    let ui_cfg = guard.config.to_ui_config();
                    drop(guard);
                    let _ = app_clone.emit(EVENT_VR_OVERLAY_CONFIG_CHANGED, ui_cfg);
                }
            });
        }
        OverlayEvent::ActivePeerChanged { .. } | OverlayEvent::ButtonPressed { .. } => {}
    }
}

/// SteamVR オーバーレイを受動接続モードで開始する（SteamVR 未起動時は `toolkit-vr` 側で自動待機）
pub fn start_vr_overlay(
    app: AppHandle,
    ui_config: OverlayUiConfig,
) -> Result<OverlayRuntimeStatus, String> {
    DESIRED_RUNNING.store(true, Ordering::Release);

    let (prev_handle, start_cfg, spec, initial_key) = {
        let mut guard = lock_service()?;
        let prev = guard.take_handle();
        guard.config.apply_ui_config(ui_config);
        guard.config.passive_connect = true;
        let start_cfg = guard.config.clone();
        let spec = build_panel_for_with_image(
            &guard.panel_state,
            start_cfg.placement,
            guard.minimap_image.as_ref(),
        );
        let key = guard.current_panel_key();
        (prev, start_cfg, spec, key)
    };

    // ロック解放後に旧ハンドル停止・新ハンドル起動を行う
    stop_handle_outside_lock(prev_handle);

    let identity = navigator_identity();
    let app_for_cb = app.clone();
    let started = match VrOverlayManager::start_passive(identity, spec, start_cfg, move |event| {
        handle_overlay_event(&app_for_cb, event);
    }) {
        Ok(h) => Arc::new(h),
        Err(err) => {
            DESIRED_RUNNING.store(false, Ordering::Release);
            return Err(err.to_string());
        }
    };

    let (status, superseded) = {
        let mut guard = lock_service()?;
        if !DESIRED_RUNNING.load(Ordering::Acquire) {
            (guard.status(), Some(started))
        } else {
            let prev = guard.handle.replace(Arc::clone(&started));
            guard.last_sent_panel_key = Some(initial_key);
            // 起動中に最新設定変更が届いていた場合は即座に再反映する
            let latest_cfg = guard.config.clone();
            let _ = started.update_config(latest_cfg);
            (started.status(), prev)
        }
    };
    stop_handle_outside_lock(superseded);

    let _ = app.emit(EVENT_VR_OVERLAY_STATUS, status.clone());
    Ok(status)
}

/// 稼働中または待機中の VR オーバーレイを停止する
pub fn stop_vr_overlay(app: AppHandle) -> Result<OverlayRuntimeStatus, String> {
    DESIRED_RUNNING.store(false, Ordering::Release);
    let prev_handle = {
        let mut guard = lock_service()?;
        guard.take_handle()
    };
    stop_handle_outside_lock(prev_handle);

    let status = lock_service()?.status();
    let _ = app.emit(EVENT_VR_OVERLAY_STATUS, status.clone());
    Ok(status)
}

/// VR オーバーレイ設定を更新する（ホスト専用パス項目は保持し稼働中は即時反映）
pub fn update_vr_overlay_config(
    ui_config: OverlayUiConfig,
) -> Result<OverlayRuntimeStatus, String> {
    let (handle, toolkit_config, status) = {
        let mut guard = lock_service()?;
        guard.config.apply_ui_config(ui_config);
        guard.update_panel_if_changed()?;
        (guard.handle.clone(), guard.config.clone(), guard.status())
    };
    if let Some(h) = handle {
        h.update_config(toolkit_config).map_err(|e| e.to_string())?;
        return Ok(h.status());
    }
    Ok(status)
}

/// ナビゲーション状態を VR パネルへ同期する（未変更時は OpenVR 転送をスキップ）
pub fn sync_vr_overlay_panel(panel: NavigatorVrPanelState) -> Result<(), String> {
    let mut guard = lock_service()?;
    let _ = guard.apply_panel_state(panel)?;
    Ok(())
}

/// Raw RGBA ミニマップフレームを検証・キャッシュし、世代番号を更新してパネルへ反映する
pub fn update_vr_overlay_minimap_raw(bytes: &[u8]) -> Result<(), String> {
    let mut guard = lock_service()?;
    let _ = guard.apply_minimap_raw_bytes(bytes)?;
    Ok(())
}

/// 現在の VR オーバーレイ稼働状態を返す
pub fn get_vr_overlay_status() -> Result<OverlayRuntimeStatus, String> {
    let (handle, fallback_status) = {
        let guard = lock_service()?;
        (
            guard.handle.clone(),
            (guard.handle.is_none()).then(|| guard.status()),
        )
    };
    if let Some(h) = handle {
        return Ok(h.status());
    }
    Ok(fallback_status.unwrap_or_else(|| OverlayRuntimeStatus::stopped(&OverlayConfig::default())))
}

/// VR パネルの現在表示をロック外で PNG Data URL として生成する
pub fn render_vr_overlay_preview(config: Option<OverlayUiConfig>) -> Result<String, String> {
    let (running_handle, static_input) = {
        let guard = lock_service()?;
        if config.is_none()
            && let Some(handle) = guard.handle.clone()
        {
            (Some(handle), None)
        } else {
            let mut cfg = guard.config.clone();
            if let Some(ui_cfg) = config {
                cfg.apply_ui_config(ui_cfg);
            }
            let spec = build_panel_for_with_image(
                &guard.panel_state,
                cfg.placement,
                guard.minimap_image.as_ref(),
            );
            (None, Some((spec, cfg)))
        }
    };

    // ロックを解放してからプレビュー生成（2 秒待ち合いデッドロックを根絶）
    let png_bytes = if let Some(handle) = running_handle {
        handle.render_preview_png().map_err(|e| e.to_string())?
    } else if let Some((spec, cfg)) = static_input {
        VrOverlayManager::render_static_preview(&spec, &cfg).map_err(|e| e.to_string())?
    } else {
        return Err("プレビュー描画対象を取得できませんでした".to_string());
    };
    Ok(encode_png_data_url(&png_bytes))
}

/// 同一手に競合する他アプリとの表示タブを切り替える
pub fn switch_vr_overlay_peer(target_app_id: String) -> Result<(), String> {
    let handle = {
        let guard = lock_service()?;
        guard.handle.clone()
    };
    let Some(h) = handle else {
        return Err("VR オーバーレイが起動していません".to_string());
    };
    h.switch_active_peer(target_app_id)
        .map_err(|e| e.to_string())
}

#[cfg(test)]
#[path = "vr_overlay_tests.rs"]
mod tests;
