//! VR オーバーレイ制御・プレビュー描画の Tauri コマンド窓口。

use crate::error::{AppError, AppResult};
use crate::services::vr_overlay::{self, NavigatorVrPanelState, VrOverlayConfigPayload};
use tauri::AppHandle;
use toolkit_vr::OverlayRuntimeStatus;

/// VR オーバーレイを開始する
#[tauri::command]
pub(crate) fn start_vr_overlay(
    app: AppHandle,
    config: VrOverlayConfigPayload,
) -> AppResult<OverlayRuntimeStatus> {
    Ok(vr_overlay::start_vr_overlay(app, config)?)
}

/// VR オーバーレイを停止する
#[tauri::command]
pub(crate) fn stop_vr_overlay(app: AppHandle) -> AppResult<OverlayRuntimeStatus> {
    Ok(vr_overlay::stop_vr_overlay(app)?)
}

/// VR オーバーレイ設定を更新する
#[tauri::command]
pub(crate) fn update_vr_overlay_config(
    config: VrOverlayConfigPayload,
) -> AppResult<OverlayRuntimeStatus> {
    Ok(vr_overlay::update_vr_overlay_config(config)?)
}

/// ナビゲーション状態を VR パネルへ同期する
#[tauri::command]
pub(crate) fn sync_vr_overlay_panel(panel: NavigatorVrPanelState) -> AppResult<()> {
    Ok(vr_overlay::sync_vr_overlay_panel(panel)?)
}

/// Raw RGBA ミニマップフレーム（先頭 8 バイト寸法ヘッダ + RGBA8888）を VR オーバーレイへ同期する
#[tauri::command]
pub(crate) fn update_vr_overlay_minimap_raw(request: tauri::ipc::Request<'_>) -> AppResult<()> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err(AppError::from(
            "VR ミニマップ同期には Raw バイナリペイロードが必要です".to_string(),
        ));
    };
    Ok(vr_overlay::update_vr_overlay_minimap_raw(bytes)?)
}

/// VR オーバーレイの現在ステータスを取得する
#[tauri::command]
pub(crate) fn get_vr_overlay_status() -> AppResult<OverlayRuntimeStatus> {
    Ok(vr_overlay::get_vr_overlay_status()?)
}

/// VR パネルの PNG プレビュー画像を生成する
#[tauri::command]
pub(crate) fn render_vr_overlay_preview(
    config: Option<VrOverlayConfigPayload>,
) -> AppResult<String> {
    Ok(vr_overlay::render_vr_overlay_preview(config)?)
}

/// 共存する別アプリへアクティブタブを切り替える
#[tauri::command]
pub(crate) fn switch_vr_overlay_peer(target_app_id: String) -> AppResult<()> {
    Ok(vr_overlay::switch_vr_overlay_peer(target_app_id)?)
}
