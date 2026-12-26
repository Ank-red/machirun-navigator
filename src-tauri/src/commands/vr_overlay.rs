//! VR オーバーレイ制御・プレビュー描画の Tauri コマンド窓口（全コマンド非同期＋ブロッキング隔離）。

use crate::error::{AppError, AppResult};
use crate::services::vr_overlay::{self, NavigatorVrPanelState};
use tauri::AppHandle;
use toolkit_vr::{OverlayRuntimeStatus, OverlayUiConfig};

async fn run_blocking<T, F>(task: F) -> AppResult<T>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T, String> + Send + 'static,
{
    tokio::task::spawn_blocking(task)
        .await
        .map_err(|e| AppError::from(format!("VR オーバーレイ処理の実行に失敗しました: {e}")))?
        .map_err(AppError::from)
}

/// VR オーバーレイを受動接続モードで開始する
#[tauri::command]
pub(crate) async fn start_vr_overlay(
    app: AppHandle,
    config: OverlayUiConfig,
) -> AppResult<OverlayRuntimeStatus> {
    run_blocking(move || vr_overlay::start_vr_overlay(&app, config)).await
}

/// VR オーバーレイを停止する
#[tauri::command]
pub(crate) async fn stop_vr_overlay(app: AppHandle) -> AppResult<OverlayRuntimeStatus> {
    run_blocking(move || vr_overlay::stop_vr_overlay(&app)).await
}

/// VR オーバーレイ設定を更新する（ローカルパス項目は型レベルで非受入）
#[tauri::command]
pub(crate) async fn update_vr_overlay_config(
    config: OverlayUiConfig,
) -> AppResult<OverlayRuntimeStatus> {
    run_blocking(move || vr_overlay::update_vr_overlay_config(config)).await
}

/// ナビゲーション状態を VR パネルへ同期する
#[tauri::command]
pub(crate) async fn sync_vr_overlay_panel(panel: NavigatorVrPanelState) -> AppResult<()> {
    run_blocking(move || vr_overlay::sync_vr_overlay_panel(panel)).await
}

/// Raw RGBA ミニマップフレーム（先頭 8 バイト寸法ヘッダ + RGBA8888）を VR オーバーレイへ同期する
#[tauri::command]
pub(crate) async fn update_vr_overlay_minimap_raw(
    request: tauri::ipc::Request<'_>,
) -> AppResult<()> {
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(raw) => raw.clone(),
        tauri::ipc::InvokeBody::Json(_) => {
            return Err(AppError::from(
                "VR ミニマップ同期には Raw バイナリペイロードが必要です".to_string(),
            ));
        }
    };
    run_blocking(move || vr_overlay::update_vr_overlay_minimap_raw(&bytes)).await
}

/// VR オーバーレイの現在ステータスを取得する
#[tauri::command]
pub(crate) async fn get_vr_overlay_status() -> AppResult<OverlayRuntimeStatus> {
    run_blocking(vr_overlay::get_vr_overlay_status).await
}

/// VR パネルの PNG プレビュー画像を生成する
#[tauri::command]
pub(crate) async fn render_vr_overlay_preview(
    config: Option<OverlayUiConfig>,
) -> AppResult<String> {
    run_blocking(move || vr_overlay::render_vr_overlay_preview(config)).await
}

/// 共存する別アプリへアクティブタブを切り替える
#[tauri::command]
pub(crate) async fn switch_vr_overlay_peer(target_app_id: String) -> AppResult<()> {
    run_blocking(move || vr_overlay::switch_vr_overlay_peer(target_app_id)).await
}
