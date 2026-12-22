//! Machirun Navigator 向け SteamVR / OpenVR オーバーレイ統合サービス。
//!
//! 独立クレート `toolkit-vr` を用い、次案内・残り距離・予想時間・移動モード・
//! 補正後進行方位・速度・OSC 接続状態を VR 空間へ表示する。
//! OpenVR の強制起動を防ぐため、SteamVR (`vrserver`) 稼働中のみ受動接続する。

use base64::Engine;
use base64::engine::general_purpose::STANDARD as BASE64_STANDARD;
use serde::{Deserialize, Serialize};
use std::sync::{Mutex, OnceLock, mpsc};
use std::thread;
use std::time::Duration;
use tauri::{AppHandle, Emitter};
use toolkit_vr::{
    OverlayConfig, OverlayEvent, OverlayRuntimeStatus, PanelSpec, VrOverlayHandle, VrOverlayManager,
};

/// SteamVR プロセス (`vrserver`) の受動監視間隔
const STEAMVR_WATCH_INTERVAL: Duration = Duration::from_millis(1500);

/// VR オーバーレイのランタイム状態更新イベント名
pub const EVENT_VR_OVERLAY_STATUS: &str = "navigator://vr-overlay-status";

/// VR 側操作で設定が変わった際のイベント名
pub const EVENT_VR_OVERLAY_CONFIG_CHANGED: &str = "navigator://vr-overlay-config-changed";

/// VR オーバーレイ操作エラーイベント名
pub const EVENT_VR_OVERLAY_ERROR: &str = "navigator://vr-overlay-error";

fn default_auto_evade_external() -> bool {
    true
}

fn default_evade_sort_order_boost() -> u32 {
    200
}

/// 光線ポインタ操作判定パラメータ
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct VrTouchConfig {
    /// コントローラ先端からパネルまでの光線が届く最大距離 [m]
    pub ray_max_distance_m: f32,
    /// 連続押下を防ぐデバウンス時間 [ms]
    pub debounce_ms: u64,
    /// 押下時のコントローラ振動パルス時間 [us]
    pub haptic_pulse_us: u16,
    /// 光線起点オフセット [m] (X, Y, Z)
    pub pointer_offset_m: [f32; 3],
}

impl Default for VrTouchConfig {
    fn default() -> Self {
        Self {
            ray_max_distance_m: 0.60,
            debounce_ms: 350,
            haptic_pulse_us: 1800,
            pointer_offset_m: [0.0, 0.0, -0.055],
        }
    }
}

/// フロントエンドから受け取る VR オーバーレイ動作設定ペイロード
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VrOverlayConfigPayload {
    /// 光線ポインタ操作設定
    pub touch: VrTouchConfig,
    /// 外部オーバーレイ競合検知時に自動退避するか
    #[serde(default = "default_auto_evade_external")]
    pub auto_evade_external: bool,
    /// 外部競合・自動退避時に描画優先度へ加算する値
    #[serde(default = "default_evade_sort_order_boost")]
    pub evade_sort_order_boost: u32,
    /// 診断モード有効フラグ
    #[serde(default)]
    pub diagnostics_enabled: bool,
    /// 診断ログ出力先パス
    #[serde(default)]
    pub diagnostics_log_path: Option<String>,
    /// その他 `OverlayConfig` フィールド群
    #[serde(flatten)]
    pub rest: serde_json::Map<String, serde_json::Value>,
}

impl VrOverlayConfigPayload {
    /// `toolkit-vr` の `OverlayConfig` へ変換する
    pub fn to_toolkit_config(&self) -> Result<OverlayConfig, String> {
        let value = serde_json::to_value(self)
            .map_err(|e| format!("VR オーバーレイ設定の変換に失敗しました: {e}"))?;
        serde_json::from_value(value).map_err(|e| format!("VR オーバーレイ設定が不正です: {e}"))
    }
}

/// フロントエンドから同期されるナビゲーション VR パネル表示状態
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
    /// パネル埋め込み用の地図 PNG Base64 文字列（任意）
    #[serde(default)]
    pub map_png_base64: Option<String>,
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
            map_png_base64: None,
            map_caption: None,
        }
    }
}

#[path = "vr_overlay_panel.rs"]
mod panel;
pub use panel::*;

/// SteamVR コアプロセス (`vrserver.exe`) の稼働を受動検出する（Windows）
#[cfg(target_os = "windows")]
pub(crate) fn is_steamvr_server_running() -> bool {
    const TH32CS_SNAPPROCESS: u32 = 0x0000_0002;
    const INVALID_HANDLE_VALUE: *mut core::ffi::c_void = (-1isize) as *mut core::ffi::c_void;
    const MAX_PATH: usize = 260;

    #[repr(C)]
    struct ProcessEntry32W {
        dw_size: u32,
        cnt_usage: u32,
        th32_process_id: u32,
        th32_default_heap_id: usize,
        th32_module_id: u32,
        cnt_threads: u32,
        th32_parent_process_id: u32,
        pc_pri_class_base: i32,
        dw_flags: u32,
        sz_exe_file: [u16; MAX_PATH],
    }

    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn CreateToolhelp32Snapshot(dw_flags: u32, th32_process_id: u32) -> *mut core::ffi::c_void;
        fn Process32FirstW(h_snapshot: *mut core::ffi::c_void, lppe: *mut ProcessEntry32W) -> i32;
        fn Process32NextW(h_snapshot: *mut core::ffi::c_void, lppe: *mut ProcessEntry32W) -> i32;
        fn CloseHandle(h_object: *mut core::ffi::c_void) -> i32;
    }

    // SAFETY: 正しい構造体サイズを設定したバッファを Toolhelp32 API へ渡し、取得したハンドルを必ず解放する。
    unsafe {
        let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snapshot.is_null() || snapshot == INVALID_HANDLE_VALUE {
            return false;
        }

        let mut entry = ProcessEntry32W {
            dw_size: std::mem::size_of::<ProcessEntry32W>() as u32,
            cnt_usage: 0,
            th32_process_id: 0,
            th32_default_heap_id: 0,
            th32_module_id: 0,
            cnt_threads: 0,
            th32_parent_process_id: 0,
            pc_pri_class_base: 0,
            dw_flags: 0,
            sz_exe_file: [0u16; MAX_PATH],
        };

        let mut found = false;
        if Process32FirstW(snapshot, &mut entry) != 0 {
            loop {
                let nul_pos = entry
                    .sz_exe_file
                    .iter()
                    .position(|&c| c == 0)
                    .unwrap_or(MAX_PATH);
                let name = String::from_utf16_lossy(&entry.sz_exe_file[..nul_pos]);
                if name.eq_ignore_ascii_case("vrserver.exe") {
                    found = true;
                    break;
                }
                if Process32NextW(snapshot, &mut entry) == 0 {
                    break;
                }
            }
        }

        let _ = CloseHandle(snapshot);
        found
    }
}

/// SteamVR コアプロセス (`vrserver`) の稼働を `/proc` から受動検出する（Linux）
#[cfg(target_os = "linux")]
pub(crate) fn is_steamvr_server_running() -> bool {
    let Ok(entries) = std::fs::read_dir("/proc") else {
        return false;
    };
    for entry in entries.flatten() {
        let file_name = entry.file_name();
        let Some(pid_str) = file_name.to_str() else {
            continue;
        };
        if !pid_str.bytes().all(|b| b.is_ascii_digit()) {
            continue;
        }
        if let Ok(comm) = std::fs::read_to_string(entry.path().join("comm"))
            && comm.trim() == "vrserver"
        {
            return true;
        }
    }
    false
}

/// 非対応 OS では常に SteamVR 未起動として扱う
#[cfg(not(any(target_os = "windows", target_os = "linux")))]
pub(crate) fn is_steamvr_server_running() -> bool {
    false
}

struct VrOverlayWatcher {
    stop_tx: mpsc::Sender<()>,
    join_handle: Option<thread::JoinHandle<()>>,
}

impl VrOverlayWatcher {
    fn stop(mut self) {
        let _ = self.stop_tx.send(());
        if let Some(handle) = self.join_handle.take() {
            let _ = handle.join();
        }
    }
}

struct VrOverlayService {
    config: OverlayConfig,
    touch_config: VrTouchConfig,
    panel_state: NavigatorVrPanelState,
    desired_running: bool,
    handle: Option<VrOverlayHandle>,
    watcher: Option<VrOverlayWatcher>,
}

impl VrOverlayService {
    fn new() -> Self {
        Self {
            config: OverlayConfig::default(),
            touch_config: VrTouchConfig::default(),
            panel_state: NavigatorVrPanelState::default(),
            desired_running: false,
            handle: None,
            watcher: None,
        }
    }

    fn status(&self) -> OverlayRuntimeStatus {
        if let Some(handle) = &self.handle {
            return handle.status();
        }
        OverlayRuntimeStatus {
            running: self.desired_running,
            steamvr_connected: false,
            backend_name: if self.desired_running {
                "OpenVR (SteamVR 起動待ち)".to_string()
            } else {
                "OpenVR (停止中)".to_string()
            },
            visible: false,
            is_active_peer: false,
            active_peer_id: None,
            peers: Vec::new(),
            external_conflicts: Vec::new(),
            hovered_button_id: None,
            mount_preset: self.config.mount_preset,
            effective_mount_preset: self.config.mount_preset,
            auto_evaded: false,
            coexistence_mode: self.config.coexistence_mode,
            diagnostics_summary: None,
            last_error: self.desired_running.then(|| {
                "SteamVR が起動すると自動で接続します（強制起動は行いません）".to_string()
            }),
        }
    }

    fn take_handle(&mut self) -> Option<VrOverlayHandle> {
        self.handle.take()
    }

    fn take_session(&mut self) -> (Option<VrOverlayWatcher>, Option<VrOverlayHandle>) {
        self.desired_running = false;
        (self.watcher.take(), self.handle.take())
    }

    fn config_event_payload(&self) -> serde_json::Value {
        let mut val = serde_json::to_value(&self.config).unwrap_or(serde_json::Value::Null);
        if let serde_json::Value::Object(ref mut map) = val
            && let Ok(touch_val) = serde_json::to_value(self.touch_config)
        {
            map.insert("touch".to_string(), touch_val);
        }
        val
    }

    fn update_panel_if_running(&self, spec: PanelSpec) {
        if let Some(handle) = &self.handle {
            let _ = handle.update_panel(spec);
        }
    }

    fn render_preview_png(
        &self,
        config_override: Option<OverlayConfig>,
    ) -> Result<Vec<u8>, String> {
        if config_override.is_none()
            && let Some(handle) = &self.handle
        {
            return handle.render_preview_png().map_err(|e| e.to_string());
        }
        let cfg = config_override.unwrap_or_else(|| self.config.clone());
        let spec = build_panel_for(&self.panel_state, cfg.placement);
        VrOverlayManager::render_static_preview(&spec, &cfg).map_err(|e| e.to_string())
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

/// アプリ終了・アップデート前に VR オーバーレイと監視スレッドを安全に停止する
pub fn stop_internal() {
    let session = service().lock().ok().map(|mut guard| guard.take_session());
    if let Some((watcher, handle)) = session {
        if let Some(w) = watcher {
            w.stop();
        }
        drop(handle);
    }
}

fn handle_overlay_event(app: &AppHandle, event: OverlayEvent) {
    match event {
        OverlayEvent::StatusChanged(status) => {
            let should_emit = service()
                .lock()
                .ok()
                .is_some_and(|guard| guard.desired_running && guard.handle.is_some());
            if should_emit {
                let _ = app.emit(EVENT_VR_OVERLAY_STATUS, status);
            }
        }
        OverlayEvent::MountPresetChanged { preset } => {
            let app_clone = app.clone();
            tauri::async_runtime::spawn(async move {
                if let Ok(mut guard) = service().lock() {
                    guard.config.mount_preset = preset;
                    let cfg = guard.config_event_payload();
                    drop(guard);
                    let _ = app_clone.emit(EVENT_VR_OVERLAY_CONFIG_CHANGED, cfg);
                }
            });
        }
        OverlayEvent::CoexistenceModeChanged { mode } => {
            let app_clone = app.clone();
            tauri::async_runtime::spawn(async move {
                if let Ok(mut guard) = service().lock() {
                    guard.config.coexistence_mode = mode;
                    let cfg = guard.config_event_payload();
                    drop(guard);
                    let _ = app_clone.emit(EVENT_VR_OVERLAY_CONFIG_CHANGED, cfg);
                }
            });
        }
        OverlayEvent::ActivePeerChanged { .. } | OverlayEvent::ButtonPressed { .. } => {}
    }
}

fn try_attach_openvr_handle(app: &AppHandle) -> Result<Option<OverlayRuntimeStatus>, String> {
    let (cfg, spec) = {
        let guard = lock_service()?;
        if !guard.desired_running || guard.handle.is_some() {
            return Ok(None);
        }
        (
            guard.config.clone(),
            build_panel_for(&guard.panel_state, guard.config.placement),
        )
    };

    let identity = navigator_identity();
    let app_for_cb = app.clone();
    let handle = VrOverlayManager::start(identity, spec, cfg, move |event| {
        handle_overlay_event(&app_for_cb, event);
    })
    .map_err(|e| e.to_string())?;

    let mut guard = lock_service()?;
    if !guard.desired_running || guard.handle.is_some() {
        drop(guard);
        drop(handle);
        return Ok(None);
    }
    guard.handle = Some(handle);
    Ok(Some(guard.status()))
}

fn detach_openvr_handle_if_needed() -> Option<OverlayRuntimeStatus> {
    let prev = {
        let mut guard = service().lock().ok()?;
        guard.take_handle()?
    };
    drop(prev);
    service().lock().ok().map(|guard| guard.status())
}

fn spawn_steamvr_watcher(app: AppHandle) -> VrOverlayWatcher {
    let (stop_tx, stop_rx) = mpsc::channel::<()>();
    let join_handle = thread::spawn(move || {
        loop {
            match stop_rx.recv_timeout(STEAMVR_WATCH_INTERVAL) {
                Ok(()) | Err(mpsc::RecvTimeoutError::Disconnected) => break,
                Err(mpsc::RecvTimeoutError::Timeout) => {}
            }

            let (desired, attached) = match service().lock() {
                Ok(guard) => (guard.desired_running, guard.handle.is_some()),
                Err(_) => break,
            };
            if !desired {
                break;
            }

            let steamvr_up = is_steamvr_server_running();
            if steamvr_up && !attached {
                match try_attach_openvr_handle(&app) {
                    Ok(Some(status)) => {
                        let _ = app.emit(EVENT_VR_OVERLAY_STATUS, status);
                    }
                    Ok(None) => {}
                    Err(err) => {
                        let _ = app.emit(EVENT_VR_OVERLAY_ERROR, err);
                    }
                }
            } else if !steamvr_up
                && attached
                && let Some(status) = detach_openvr_handle_if_needed()
            {
                let _ = app.emit(EVENT_VR_OVERLAY_STATUS, status);
            }
        }
    });

    VrOverlayWatcher {
        stop_tx,
        join_handle: Some(join_handle),
    }
}

/// SteamVR オーバーレイを開始する（SteamVR 未起動時は受動待機）
pub fn start_vr_overlay(
    app: AppHandle,
    config: VrOverlayConfigPayload,
) -> Result<OverlayRuntimeStatus, String> {
    let touch_config = config.touch;
    let toolkit_config = config.to_toolkit_config()?;

    let prev_session = {
        let mut guard = lock_service()?;
        guard.take_session()
    };
    if let Some(w) = prev_session.0 {
        w.stop();
    }
    drop(prev_session.1);

    {
        let mut guard = lock_service()?;
        guard.config = toolkit_config;
        guard.touch_config = touch_config;
        guard.desired_running = true;
    }

    if is_steamvr_server_running() {
        try_attach_openvr_handle(&app)?;
    }

    let watcher = spawn_steamvr_watcher(app.clone());
    let status = {
        let mut guard = lock_service()?;
        guard.watcher = Some(watcher);
        guard.status()
    };

    let _ = app.emit(EVENT_VR_OVERLAY_STATUS, status.clone());
    Ok(status)
}

/// 稼働中または待機中の VR オーバーレイを停止する
pub fn stop_vr_overlay(app: AppHandle) -> Result<OverlayRuntimeStatus, String> {
    let prev_session = {
        let mut guard = lock_service()?;
        guard.take_session()
    };
    if let Some(w) = prev_session.0 {
        w.stop();
    }
    drop(prev_session.1);

    let status = lock_service()?.status();
    let _ = app.emit(EVENT_VR_OVERLAY_STATUS, status.clone());
    Ok(status)
}

/// VR オーバーレイ設定を更新する（稼働中は即時反映）
pub fn update_vr_overlay_config(
    config: VrOverlayConfigPayload,
) -> Result<OverlayRuntimeStatus, String> {
    let touch_config = config.touch;
    let toolkit_config = config.to_toolkit_config()?;
    let mut guard = lock_service()?;
    let placement_changed = guard.config.placement != toolkit_config.placement;
    guard.touch_config = touch_config;
    guard.config = toolkit_config.clone();
    if let Some(handle) = &guard.handle {
        if placement_changed {
            let spec = build_panel_for(&guard.panel_state, toolkit_config.placement);
            handle.update_panel(spec).map_err(|e| e.to_string())?;
        }
        handle
            .update_config(toolkit_config)
            .map_err(|e| e.to_string())?;
    }
    Ok(guard.status())
}

/// ナビゲーション状態を VR パネルへ同期する
pub fn sync_vr_overlay_panel(panel: NavigatorVrPanelState) -> Result<(), String> {
    let mut guard = lock_service()?;
    let spec = build_panel_for(&panel, guard.config.placement);
    guard.panel_state = panel;
    guard.update_panel_if_running(spec);
    Ok(())
}

/// 現在の VR オーバーレイ稼働状態を返す
pub fn get_vr_overlay_status() -> Result<OverlayRuntimeStatus, String> {
    Ok(lock_service()?.status())
}

/// VR パネルの現在表示を PNG Data URL として生成する
pub fn render_vr_overlay_preview(config: Option<VrOverlayConfigPayload>) -> Result<String, String> {
    let toolkit_override = config.map(|c| c.to_toolkit_config()).transpose()?;
    let png_bytes = lock_service()?.render_preview_png(toolkit_override)?;
    Ok(encode_png_data_url(&png_bytes))
}

/// 同一手に競合する他アプリとの表示タブを切り替える
pub fn switch_vr_overlay_peer(target_app_id: String) -> Result<(), String> {
    let guard = lock_service()?;
    let Some(handle) = &guard.handle else {
        return Err("VR オーバーレイが起動していません".to_string());
    };
    handle
        .switch_active_peer(target_app_id)
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use toolkit_vr::PanelPlacement;

    const DUMMY_1X1_PNG_BASE64: &str = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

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

        let preview =
            VrOverlayManager::render_static_preview(&panel_b64, &OverlayConfig::default())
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
}
