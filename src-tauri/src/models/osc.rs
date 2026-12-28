//! OSC 位置受信の設定・座標・ステータス・テレメトリ調停型定義（基盤型は `toolkit-machirun` を再利用）。

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
pub use toolkit_machirun::{
    OscBindMode, OscConfig, OscRelayRole, OscRuntimeInfo, Pose, TelemetryOwnerRole,
    TelemetryOwnershipStatus,
};

/// フロントエンドへ送出する OSC 座標受信イベント
#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OscPoseEvent {
    /// 受信した座標・姿勢
    pub pose: Pose,
    /// 受信時刻（UTC ISO 8601、表示・後方互換用）
    pub received_at: DateTime<Utc>,
    /// 単調非減少の受信 Unix 時刻 [ms]（NTP 微小逆行時の全履歴消去防止用）
    pub received_at_ms: i64,
}

/// OSC 受信サービスの現在ステータス
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OscStatus {
    /// 受信タスクが稼働中か
    pub is_listening: bool,
    /// 実効または設定済みのポート割当方式（`auto` / `manual`）
    pub mode: OscBindMode,
    /// 正規化済みホスト名
    pub host: String,
    /// 固定設定の受信ポート番号
    pub recv_port: u16,
    /// 実際にバインド中のローカル UDP ポート番号（稼働中のみ）
    pub bound_port: Option<u16>,
    /// 現在のループバック受信・リレー動作ロール
    pub relay_role: OscRelayRole,
    /// 最新受信座標
    pub latest_pose: Option<Pose>,
    /// 最終受信時刻（UTC ISO 8601）
    pub last_received_at: Option<DateTime<Utc>>,
    /// 最終受信 Unix 時刻 [ms]（単調非減少）
    pub last_received_at_ms: Option<i64>,
}
