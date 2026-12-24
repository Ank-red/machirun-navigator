/** アプリ固有の補助型定義（地図・経路・テレメトリ基盤型は @ankred/toolkit-machirun を利用） */

/** OSC 受信設定 */
export interface OscConfig {
  /** バインド対象ループバックホスト（`127.0.0.1` / `localhost` / `::1`） */
  readonly host: string;
  /** UDP 受信ポート番号（1〜65535、既定 `9001`） */
  readonly recvPort: number;
}

/** VRChat `/usercamera/Pose` 座標・姿勢 */
export interface OscPose {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly rx: number;
  readonly ry: number;
  readonly rz: number;
}

/** OSC 座標受信イベント */
export interface OscPoseEvent {
  readonly pose: OscPose;
  readonly receivedAt: string;
  /** 単調非減少の受信 Unix 時刻（ms、NTP 微小逆行時の履歴消去防止用） */
  readonly receivedAtMs?: number;
}

/** OSC 受信リレーの動作ロール */
export type OscRelayRole = "stopped" | "leader" | "follower" | "conflict";

/** OSC 受信ステータス */
export interface OscStatus {
  /** 受信タスクが稼働中か */
  readonly isListening: boolean;
  /** 正規化済みホスト名 */
  readonly host: string;
  /** 受信ポート番号 */
  readonly recvPort: number;
  /** 現在のループバックリレー動作ロール */
  readonly relayRole: OscRelayRole;
  /** 最新受信座標 */
  readonly latestPose: OscPose | null;
  /** 最終受信時刻（UTC ISO 8601） */
  readonly lastReceivedAt: string | null;
  /** 最終受信 Unix 時刻（ms、単調非減少） */
  readonly lastReceivedAtMs?: number | null;
}

/** アップデート確認チャンネル種別 */
export type UpdateChannel = "stable" | "pre-release";

/** アップデート適用スコープ種別 */
export type UpdateScope = "same-major" | "major";

/** 検出済みアップデート情報 */
export interface AvailableUpdateInfo {
  readonly version: string;
  readonly body: string;
  readonly date: string | null;
}

/** 同一メジャー優先更新・大型アップデート確認サマリ */
export interface UpdateCheckSummary {
  readonly sameMajor: AvailableUpdateInfo | null;
  readonly majorUpgrade: AvailableUpdateInfo | null;
}

/** ダウンロード進捗イベント */
export interface UpdateProgressEvent {
  readonly downloadedBytes: number;
  readonly totalBytes: number | null;
  readonly percent: number;
}

/** サードパーティライセンス帰属表示エントリ */
export interface LicenseAttribution {
  readonly name: string;
  readonly license: string;
  readonly description: string;
  readonly url: string;
}
