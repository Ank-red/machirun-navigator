//! 機能ごとの実処理サービス群。

pub(crate) mod local_map;
pub(crate) mod osc;
pub(crate) mod telemetry;
pub(crate) mod updater;
pub(crate) mod vr_overlay;

/// アップデート適用や終了時にバックグラウンドの OSC 受信・VR オーバーレイを安全に停止する
pub(crate) fn stop_background_outputs() {
    vr_overlay::stop_internal();
    osc::stop_global_osc_on_shutdown();
}
