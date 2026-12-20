//! ループバック限定 OSC 受信の Tauri コマンド窓口。

use crate::error::{AppError, AppResult};
use crate::models::osc::{OscConfig, OscStatus};
use crate::services::osc::{self, EVENT_OSC_POSE};
use tauri::{AppHandle, Emitter};

/// 現在の OSC 受信ステータスを返す
#[tauri::command]
pub(crate) fn get_osc_status() -> OscStatus {
    osc::global_osc_state().status()
}

/// ループバック限定の OSC 座標受信を開始する（既存受信があれば先に停止）
#[tauri::command]
pub(crate) async fn start_osc_listener(app: AppHandle, config: OscConfig) -> AppResult<OscStatus> {
    let validated = osc::validate_osc_config(config)?;
    let state = osc::global_osc_state();
    if let Some(prev) = state.take_running() {
        prev.stop().await;
    }

    let app_handle = app.clone();
    let running = osc::spawn_osc_listener(
        &validated,
        state.latest_pose_arc(),
        state.last_received_at_arc(),
        move |event| {
            let _ = app_handle.emit(EVENT_OSC_POSE, event);
        },
    )
    .await?;

    state.set_running(validated, running);
    Ok(state.status())
}

/// 稼働中の OSC 座標受信を停止して UDP ポートを解放する
#[tauri::command]
pub(crate) async fn stop_osc_listener() -> AppResult<OscStatus> {
    let state = osc::global_osc_state();
    if let Some(prev) = state.take_running() {
        prev.stop().await;
    }
    let status = state.status();
    if status.is_listening {
        return Err(AppError::Osc(
            "OSC 受信の停止が完了しませんでした".to_string(),
        ));
    }
    Ok(status)
}
