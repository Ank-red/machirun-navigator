//! ループバック限定 OSC 受信・Leader/Follower リレーの Tauri コマンド窓口。

use crate::error::{AppError, AppResult};
use crate::models::osc::{OscConfig, OscStatus};
use crate::services::osc::{self, DEFAULT_APP_ID, EVENT_OSC_POSE, EVENT_OSC_STATUS};
use std::sync::Arc;
use tauri::{AppHandle, Emitter};

/// 現在の OSC 受信ステータスを返す
#[tauri::command]
pub(crate) fn get_osc_status() -> OscStatus {
    osc::global_osc_state().status()
}

/// ループバック限定の OSC 座標受信（Leader / Follower リレー）を開始する（既存受信があれば先に停止）
#[tauri::command]
pub(crate) async fn start_osc_listener(app: AppHandle, config: OscConfig) -> AppResult<OscStatus> {
    let validated = osc::validate_osc_config(config)?;
    let state = osc::global_osc_state();
    if let Some(prev) = state.take_running() {
        prev.stop().await;
    }

    let app_for_pose = app.clone();
    let app_for_role = app.clone();
    let state_for_role = Arc::clone(&state);

    let spawned = match osc::spawn_osc_listener_with_options(
        &validated,
        DEFAULT_APP_ID,
        state.latest_pose_arc(),
        state.last_received_at_arc(),
        move |event| {
            let _ = app_for_pose.emit(EVENT_OSC_POSE, event);
        },
        move |role| {
            state_for_role.set_relay_role(role);
            let _ = app_for_role.emit(EVENT_OSC_STATUS, state_for_role.status());
        },
    )
    .await
    {
        Ok(spawned) => spawned,
        Err(err) => {
            if osc::is_port_conflict_error(&err) {
                state.set_conflict(&validated);
                let _ = app.emit(EVENT_OSC_STATUS, state.status());
            }
            return Err(err);
        }
    };

    state.set_running(validated, spawned.running, spawned.initial_role);
    let status = state.status();
    let _ = app.emit(EVENT_OSC_STATUS, status.clone());
    Ok(status)
}

/// 稼働中の OSC 座標受信を停止して UDP ポートまたは購読登録を解放する
#[tauri::command]
pub(crate) async fn stop_osc_listener(app: AppHandle) -> AppResult<OscStatus> {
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
    let _ = app.emit(EVENT_OSC_STATUS, status.clone());
    Ok(status)
}
