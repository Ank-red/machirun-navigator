//! Machirun Navigator のネイティブバックエンド。
//!
//! - `commands/`: フロントエンドから呼び出す Tauri コマンド窓口
//! - `services/`: OSC 受信・ローカル地図検証読込・E2EE テレメトリ・自動更新
//! - `models/`: フロントエンドとやり取りするデータ構造
//! - `error.rs`: アプリ共通のエラー型

mod commands;
mod error;
mod models;
mod services;

use tauri::WindowEvent;

/// Tauri アプリケーションを初期化して実行するエントリーポイント
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            Ok(())
        })
        .on_window_event(|_window, event| {
            if matches!(event, WindowEvent::CloseRequested { .. }) {
                services::stop_background_outputs();
            }
        })
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .invoke_handler(tauri::generate_handler![
            commands::osc::get_osc_status,
            commands::osc::start_osc_listener,
            commands::osc::stop_osc_listener,
            commands::local_map::pick_local_map_folder,
            commands::local_map::read_local_map_manifest,
            commands::local_map::read_local_map_text,
            commands::local_map::read_local_map_image,
            commands::telemetry::save_telemetry_envelope,
            commands::telemetry::post_telemetry_envelope,
            commands::updater::check_update_with_endpoint,
            commands::updater::install_update_with_endpoint
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
