//! ループバック限定 OSC 受信（`OSCQuery` 自動割当／共有リレー）とテレメトリ調停の Tauri コマンド窓口。

use crate::error::{AppError, AppResult};
use crate::models::osc::{OscConfig, OscStatus, TelemetryOwnershipStatus};
use crate::services::osc::{self, DEFAULT_APP_ID, EVENT_OSC_POSE, EVENT_OSC_STATUS};
use std::sync::Arc;
use tauri::{AppHandle, Emitter};

/// 現在の OSC 受信ステータスを返す
#[tauri::command]
pub(crate) fn get_osc_status() -> OscStatus {
    osc::global_osc_state().status()
}

/// エコシステム共有の OSC 設定を読み込んで返す
#[tauri::command]
pub(crate) fn get_shared_osc_config() -> OscConfig {
    osc::global_osc_state().shared_osc_config()
}

/// エコシステム共有の OSC 設定を検証のうえ保存する
#[tauri::command]
pub(crate) async fn save_shared_osc_config(config: OscConfig) -> AppResult<OscConfig> {
    let validated = osc::validate_osc_config(config)?;
    tokio::task::spawn_blocking(move || osc::global_osc_state().save_osc_config(&validated))
        .await
        .map_err(|err| AppError::Osc(format!("共有 OSC 設定保存タスクに失敗しました: {err}")))?
}

/// プロセス間のテレメトリ単一送信オーナー状態を同期して返す
#[tauri::command]
pub(crate) fn sync_telemetry_ownership(opted_in: bool) -> TelemetryOwnershipStatus {
    osc::global_osc_state().sync_telemetry_ownership(opted_in)
}

/// ループバック限定の OSC 座標受信を開始する（既存受信があれば先に停止）
#[tauri::command]
pub(crate) async fn start_osc_listener(app: AppHandle, config: OscConfig) -> AppResult<OscStatus> {
    let validated = osc::validate_osc_config(config)?;
    let state = osc::global_osc_state();
    let validated = state.save_osc_config(&validated)?;
    let (session_id, prev_handle) = state.begin_new_session();
    if let Some(prev) = prev_handle {
        prev.stop().await;
    }

    let app_for_pose = app.clone();
    let state_for_pose = Arc::clone(&state);
    let app_for_role = app.clone();
    let state_for_role = Arc::clone(&state);

    let (handle, initial_role, runtime) = match osc::spawn_osc_listener(
        &validated,
        DEFAULT_APP_ID,
        state.shared_pose_state(),
        move |event| {
            if state_for_pose.is_current_session(session_id) {
                let _ = app_for_pose.emit(EVENT_OSC_POSE, event);
            }
        },
        move |role| {
            if state_for_role.set_relay_role_for_session(session_id, role) {
                let _ = app_for_role.emit(EVENT_OSC_STATUS, state_for_role.status());
            }
        },
    )
    .await
    {
        Ok(res) => res,
        Err(err) => {
            let (app_err, is_conflict) = osc::convert_spawn_error(err);
            if is_conflict && state.set_conflict_for_session(session_id, &validated) {
                let _ = app.emit(EVENT_OSC_STATUS, state.status());
            }
            return Err(app_err);
        }
    };

    if let Err(stale_handle) =
        state.set_running_for_session(session_id, validated, handle, initial_role, runtime)
    {
        stale_handle.stop().await;
        return Ok(state.status());
    }
    let status = state.status();
    let _ = app.emit(EVENT_OSC_STATUS, status.clone());
    Ok(status)
}

/// 稼働中の OSC 座標受信を停止して UDP ポート・購読・テレメトリ送信オーナー登録を解放する
#[tauri::command]
pub(crate) async fn stop_osc_listener(app: AppHandle) -> AppResult<OscStatus> {
    let state = osc::global_osc_state();
    state.leave_telemetry();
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
