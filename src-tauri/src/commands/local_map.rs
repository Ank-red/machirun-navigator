//! ローカル地図フォルダ選択・安全読込の Tauri コマンド窓口。

use crate::error::{AppError, AppResult};
use crate::models::local_map::{LocalMapImageAsset, LocalMapManifestResult, LocalMapTextAsset};
use crate::services::local_map;

/// ネイティブフォルダ選択ダイアログを開き、選択された地図フォルダパスを返す
#[tauri::command]
pub(crate) async fn pick_local_map_folder() -> AppResult<Option<String>> {
    tauri::async_runtime::spawn_blocking(local_map::pick_local_map_folder)
        .await
        .map_err(|e| AppError::Io(format!("フォルダ選択処理が中断されました: {e}")))
}

/// 指定フォルダ内の `manifest.json` を安全に読み込む
#[tauri::command]
pub(crate) async fn read_local_map_manifest(
    folder_path: String,
) -> AppResult<LocalMapManifestResult> {
    tauri::async_runtime::spawn_blocking(move || local_map::read_local_map_manifest(&folder_path))
        .await
        .map_err(|e| AppError::Io(format!("マニフェスト読込処理が中断されました: {e}")))?
}

/// 指定フォルダ配下の GeoJSON / JSON ファイルを安全に読み込む
#[tauri::command]
pub(crate) async fn read_local_map_text(
    folder_path: String,
    relative_path: String,
) -> AppResult<LocalMapTextAsset> {
    tauri::async_runtime::spawn_blocking(move || {
        local_map::read_local_map_text(&folder_path, &relative_path)
    })
    .await
    .map_err(|e| AppError::Io(format!("レイヤー読込処理が中断されました: {e}")))?
}

/// 指定フォルダ配下の背景画像を安全に読み込み Base64 data URL として返す
#[tauri::command]
pub(crate) async fn read_local_map_image(
    folder_path: String,
    relative_path: String,
) -> AppResult<LocalMapImageAsset> {
    tauri::async_runtime::spawn_blocking(move || {
        local_map::read_local_map_image(&folder_path, &relative_path)
    })
    .await
    .map_err(|e| AppError::Io(format!("背景画像読込処理が中断されました: {e}")))?
}
