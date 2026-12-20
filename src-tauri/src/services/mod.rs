//! 機能ごとの実処理サービス群。

pub(crate) mod local_map;
pub(crate) mod osc;
pub(crate) mod telemetry;
pub(crate) mod updater;

/// アップデート適用や終了時にバックグラウンドの OSC 受信タスクを安全に停止する
pub(crate) fn stop_background_outputs() {
    osc::stop_global_osc_on_shutdown();
}
