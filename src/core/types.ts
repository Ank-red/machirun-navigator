/** アプリ固有の補助型定義（地図・経路・テレメトリ基盤型は @ankred/toolkit-machirun を利用） */

import type {
  GeoBounds,
  MapLayerCategory,
  MapLayerSource,
  WorldBounds2D,
  WorldCoordinateTransform,
  WorldPoint,
} from "@ankred/toolkit-machirun";

/** 地図データソース種別 */
export type MapSourceKind = "local" | "remote" | "tauri-folder";

/** 地図配信ソース設定 */
export interface MapSourceProfile {
  /** ソース種別 */
  readonly kind: MapSourceKind;
  /** UI 表示ラベル */
  readonly label: string;
  /** `manifest.json` 取得 URL（`tauri-folder` 時は空文字可） */
  readonly manifestUrl: string;
  /** ローカルフォルダ絶対パス（`tauri-folder` 時のみ使用） */
  readonly folderPath?: string;
}

/** オルソ画像背景の地理・ワールド境界スナップショット */
export interface OrthoBoundsSnapshot {
  /** 地理座標境界（度） */
  readonly geoBounds: GeoBounds;
  /** ワールド平面座標境界（メートル） */
  readonly worldBounds: WorldBounds2D;
}

/** 経路探索用エンドポイント候補一覧とワールド座標対応表 */
export interface RouteEndpointCatalog {
  /** UI 選択肢一覧 */
  readonly options: ReadonlyArray<{
    readonly id: string;
    readonly label: string;
    readonly category?: MapLayerCategory;
  }>;
  /** 候補 ID → ワールド座標の参照マップ */
  readonly coordinates: Map<string, WorldPoint>;
}

/** 地図レイヤー読み込み結果 */
export interface LoadedMapDataset {
  /** 読み込み済みレイヤー配列 */
  readonly layers: MapLayerSource[];
  /** 生成日時（ISO 8601） */
  readonly generatedAt: string;
  /** データバージョン（省略可） */
  readonly dataVersion?: string;
  /** 座標変換パラメータ */
  readonly coordinateTransform: WorldCoordinateTransform;
  /** マニフェスト定義または地物群から算出した全体地理境界 */
  readonly bounds: GeoBounds;
  /** マニフェストに含まれる背景タイル候補 */
  readonly tilePresets: ReadonlyArray<{
    readonly id: string;
    readonly name: string;
    readonly tileUrlTemplate: string;
    readonly minZoom: number;
    readonly maxZoom: number;
    readonly bounds?: GeoBounds;
    readonly tileSize?: number;
  }>;
}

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
}

/** ビルド時注入される単一コミット情報 */
export interface CommitEntry {
  readonly hash: string;
  readonly date: string;
  readonly subject: string;
  readonly versionTag?: string;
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
