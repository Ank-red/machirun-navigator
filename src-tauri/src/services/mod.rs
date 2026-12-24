//! 機能ごとの実処理サービス群。

pub(crate) mod osc;
pub(crate) mod updater;
pub(crate) mod vr_overlay;

/// ウィンドウ終了時（同期コンテキスト）にバックグラウンドの OSC 受信・VR オーバーレイへ停止を送る
pub(crate) fn stop_background_outputs() {
    vr_overlay::stop_internal();
    osc::stop_global_osc_on_shutdown();
}

/// アップデート適用直前（非同期コンテキスト）に VR 停止と OSC `Yield`/`Unsub` 送出完了まで待機する
pub(crate) async fn stop_background_outputs_async() {
    let _ = tokio::task::spawn_blocking(vr_overlay::stop_internal).await;
    osc::stop_global_osc_async().await;
}
