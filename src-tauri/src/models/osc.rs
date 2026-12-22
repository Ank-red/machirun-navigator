//! OSC 位置受信の設定・座標・ステータス型定義。

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

/// 既定の OSC 受信ホスト（ループバック限定）
pub const DEFAULT_OSC_HOST: &str = "127.0.0.1";

/// 既定の VRChat OSC 受信ポート
pub const DEFAULT_OSC_RECV_PORT: u16 = 9001;

/// OSC 受信設定
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OscConfig {
    /// バインド対象ホスト（`127.0.0.1` / `localhost` / `::1` のみ許可）
    pub host: String,
    /// UDP 受信ポート番号（1〜65535、既定 `9001`）
    pub recv_port: u16,
}

impl Default for OscConfig {
    fn default() -> Self {
        Self {
            host: DEFAULT_OSC_HOST.to_string(),
            recv_port: DEFAULT_OSC_RECV_PORT,
        }
    }
}

/// VRChat `/usercamera/Pose` から抽出された座標・姿勢
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Pose {
    /// ワールド X 座標（メートル）
    pub x: f32,
    /// ワールド Y 座標（メートル）
    pub y: f32,
    /// ワールド Z 座標（メートル）
    pub z: f32,
    /// X 軸回転角（度）
    pub rx: f32,
    /// Y 軸回転角（度）
    pub ry: f32,
    /// Z 軸回転角（度）
    pub rz: f32,
}

/// フロントエンドへ送出する OSC 座標受信イベント
#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OscPoseEvent {
    /// 受信した座標・姿勢
    pub pose: Pose,
    /// 受信時刻（UTC ISO 8601）
    pub received_at: DateTime<Utc>,
}

/// OSC 受信リレーの動作ロール
#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum OscRelayRole {
    /// 受信停止中
    #[default]
    Stopped,
    /// ポートを排他保持し他ピアへ中継する親受信ロール
    Leader,
    /// 親ピアからループバック中継を受ける子受信ロール
    Follower,
    /// 外部の非対応アプリケーションがポートを占有中
    Conflict,
}

/// OSC 受信サービスの現在ステータス
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OscStatus {
    /// 受信タスクが稼働中か
    pub is_listening: bool,
    /// 正規化済みホスト名
    pub host: String,
    /// 受信ポート番号
    pub recv_port: u16,
    /// 現在のループバックリレー動作ロール
    pub relay_role: OscRelayRole,
    /// 最新受信座標
    pub latest_pose: Option<Pose>,
    /// 最終受信時刻
    pub last_received_at: Option<DateTime<Utc>>,
}
