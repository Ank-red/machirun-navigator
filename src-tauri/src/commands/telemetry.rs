//! オプトイン式移動ログ封筒の保存・HTTPS 送信 Tauri コマンド窓口。

use crate::error::{AppError, AppResult};
use crate::services::telemetry;

/// 暗号化済み移動ログ封筒を保存ダイアログでローカルへ書き出す
#[tauri::command]
pub(crate) async fn save_telemetry_envelope(envelope_json: String) -> AppResult<Option<String>> {
    tauri::async_runtime::spawn_blocking(move || {
        telemetry::save_telemetry_envelope_dialog(&envelope_json)
    })
    .await
    .map_err(|e| AppError::Telemetry(format!("封筒保存処理が中断されました: {e}")))?
}

/// 暗号化済み移動ログ封筒を指定 HTTPS Drop Box URL へ POST 送信する
#[tauri::command]
pub(crate) async fn post_telemetry_envelope(
    endpoint_url: String,
    envelope_json: String,
) -> AppResult<u16> {
    telemetry::post_telemetry_envelope(&endpoint_url, &envelope_json).await
}
