/** VR ミニマップ再描画制御（速度バケット・静止ヒステリシス・可視ゲート・Raw RGBA パック） */

import type {
  MapLayerSource,
  MapOrientationMode,
  PositionSnapshot,
  RoutePlan,
  RouteProgress,
  WorldCoordinateTransform,
} from "@ankred/toolkit-machirun";

/** 自動ズーム用の速度バケットしきい値（m/s） */
export const VR_MINIMAP_SPEED_BUCKETS_MPS: readonly number[] = [0, 6, 13, 22];

/** ミニマップ再描画を発生させる水平移動距離のしきい値（メートル） */
export const VR_MINIMAP_MOVE_THRESHOLD_M = 1.5;

/** ミニマップ再描画を発生させる進行方位変化のしきい値（度） */
export const VR_MINIMAP_YAW_THRESHOLD_DEG = 4.0;

/** 移動中のミニマップ最小描画間隔（ミリ秒、最大約 2.2 Hz） */
export const VR_MINIMAP_SYNC_INTERVAL_MS = 450;

/** Raw RGBA ミニマップフレームの先頭ヘッダ長（width: u32 LE, height: u32 LE） */
export const VR_MINIMAP_RAW_HEADER_BYTES = 8;

/** 各辺の最大許可ピクセル寸法（`toolkit-vr` の上限と一致） */
export const VR_MINIMAP_MAX_DIMENSION_PX = 1024;

/** 配置方式ごとのミニマップ描画目標サイズ（px） */
export const VR_MINI_MAP_SIZE_BY_PLACEMENT: Record<
  "wrist" | "headLocked",
  { readonly widthPx: number; readonly heightPx: number }
> = {
  wrist: { widthPx: 464, heightPx: 471 },
  headLocked: { widthPx: 472, heightPx: 340 },
};

/** 手首表示時に共存タブ欄（ピア 2 件以上）を確保した際のミニマップ描画高さ（px） */
export const VR_WRIST_MINI_MAP_WITH_TABS_HEIGHT_PX = 417;

/** ミニマップ再描画キャッシュキー生成の入力 */
export interface VrMiniMapRenderKeyInput {
  /** パネル配置方式 */
  readonly placement: "wrist" | "headLocked";
  /** 地図回転モード（北が上 / 進行方向が上） */
  readonly orientationMode: MapOrientationMode;
  /** 描画目標サイズ（px） */
  readonly size: { readonly widthPx: number; readonly heightPx: number };
  /** 現在の地図レイヤー配列 */
  readonly layers: readonly MapLayerSource[];
  /** ワールド⇔地理座標変換 */
  readonly transform: WorldCoordinateTransform;
  /** 案内中の経路計画 */
  readonly routePlan: RoutePlan | null;
  /** 最新の経路進行状況 */
  readonly routeProgress: RouteProgress | null;
  /** 最新の現在地スナップショット */
  readonly currentPosition: PositionSnapshot | null;
  /** 現在地未取得時の地図中心座標 */
  readonly mapCenter: { readonly lon: number; readonly lat: number };
}

/** 静止ヒステリシス判定用の前回描画スナップショット */
export interface VrMiniMapRenderSnapshot {
  /** 姿勢を除く静的コンテキストキー（配置・回転・サイズ・レイヤー・変換・経路・速度バケット） */
  readonly contextKey: string;
  /** 描画基準ワールド X 座標（現在地未取得時は `null`） */
  readonly x: number | null;
  /** 描画基準ワールド Z 座標（現在地未取得時は `null`） */
  readonly z: number | null;
  /** 描画基準方位角（度、北上固定または未取得時は `null`） */
  readonly yawDeg: number | null;
  /** 現在地未取得時の地図中心経度 */
  readonly centerLon: number | null;
  /** 現在地未取得時の地図中心緯度 */
  readonly centerLat: number | null;
  /** 距離計算に使用する経度 1 度あたりメートル数 */
  readonly metersPerDegreeLon: number;
  /** 距離計算に使用する緯度 1 度あたりメートル数 */
  readonly metersPerDegreeLat: number;
}

/** 可視状態ゲート判定入力 */
export interface VrMiniMapVisibilityGateInput {
  /** 設定画面のプレビュー表示中フラグ */
  readonly previewVisible: boolean;
  /** VR オーバーレイ稼働状態（必要項目のみ） */
  readonly status: {
    readonly running: boolean;
    readonly steamvrConnected: boolean;
    readonly visible: boolean;
    readonly isActivePeer: boolean;
  };
  /** 現在のパネル配置方式 */
  readonly placement: "wrist" | "headLocked";
}

/**
 * 速度（m/s）を自動ズーム用の離散バケット値（`0` / `6` / `13` / `22`）へ量子化する
 */
export function bucketMiniMapSpeedMps(speedMps: number | undefined): number {
  if (speedMps === undefined || !Number.isFinite(speedMps) || speedMps < 6) {
    return 0;
  }
  if (speedMps < 13) return 6;
  if (speedMps < 22) return 13;
  return 22;
}

/**
 * パネル配置方式と共存ピア数に対応するミニマップ描画サイズ（px）を返す
 *
 * 手首表示では共存ピアが 2 件以上あると上部タブ欄が確保されるため、
 * 描画高さを `417px`（通常時 `471px`）へ切り替える。
 */
export function resolveVrMiniMapSize(
  placement: "wrist" | "headLocked",
  peerCount: number = 0,
): {
  readonly widthPx: number;
  readonly heightPx: number;
} {
  if (placement === "wrist") {
    return {
      widthPx: VR_MINI_MAP_SIZE_BY_PLACEMENT.wrist.widthPx,
      heightPx:
        peerCount >= 2
          ? VR_WRIST_MINI_MAP_WITH_TABS_HEIGHT_PX
          : VR_MINI_MAP_SIZE_BY_PLACEMENT.wrist.heightPx,
    };
  }
  return VR_MINI_MAP_SIZE_BY_PLACEMENT[placement];
}

const layerSigCache = new WeakMap<readonly MapLayerSource[], string>();

/**
 * 姿勢を除くミニマップ描画コンテキストキー（配置・回転・サイズ・速度バケット・経路・レイヤー・変換）を生成する
 */
export function buildVrMiniMapContextKey(
  input: VrMiniMapRenderKeyInput,
): string {
  const layerSig = resolveLayerSignature(input.layers);
  const speedBucket = bucketMiniMapSpeedMps(input.currentPosition?.speedMps);
  const routeSig = input.routePlan
    ? `r:${input.routePlan.edgeIds.join(".")}:${Math.round(input.routePlan.totalDistanceM)}:${input.routeProgress?.nextStepIndex ?? -1}`
    : "r:none";
  const transformSig = `${input.transform.originLon.toFixed(5)},${input.transform.originLat.toFixed(5)}`;
  return `${input.placement}|${input.orientationMode}|${input.size.widthPx}x${input.size.heightPx}|s:${speedBucket}|${routeSig}|${layerSig}|${transformSig}`;
}

function resolveLayerSignature(layers: readonly MapLayerSource[]): string {
  const cached = layerSigCache.get(layers);
  if (cached !== undefined) return cached;
  const sig = layers
    .map(
      (layer) =>
        `${layer.entry.id}:${layer.visible ? 1 : 0}:${layer.collection.features.length}`,
    )
    .join(",");
  layerSigCache.set(layers, sig);
  return sig;
}

/**
 * ミニマップ再描画の要否判定に使うキャッシュキーを生成する
 *
 * 微細な速度変動は無視し、自動ズーム用の速度バケット（0 / 6 / 13 / 22 m/s）のみを反映する。
 */
export function buildVrMiniMapRenderKey(
  input: VrMiniMapRenderKeyInput,
): string {
  const contextKey = buildVrMiniMapContextKey(input);
  const posSig = input.currentPosition
    ? `p:${input.currentPosition.x.toFixed(1)},${input.currentPosition.z.toFixed(1)},${input.orientationMode === "heading-up" ? Math.round(input.currentPosition.yawDeg ?? 0) : 0}`
    : `c:${input.mapCenter.lon.toFixed(5)},${input.mapCenter.lat.toFixed(5)}`;
  return `${contextKey}|${posSig}`;
}

/**
 * ヒステリシス判定用の現在ミニマップ描画スナップショットを生成する
 */
export function createVrMiniMapRenderSnapshot(
  input: VrMiniMapRenderKeyInput,
): VrMiniMapRenderSnapshot {
  const contextKey = buildVrMiniMapContextKey(input);
  const pos = input.currentPosition;
  if (pos) {
    const yawDeg =
      input.orientationMode === "heading-up" &&
      pos.yawDeg !== undefined &&
      Number.isFinite(pos.yawDeg)
        ? pos.yawDeg
        : null;
    return {
      contextKey,
      x: pos.x,
      z: pos.z,
      yawDeg,
      centerLon: null,
      centerLat: null,
      metersPerDegreeLon: input.transform.metersPerDegreeLon,
      metersPerDegreeLat: input.transform.metersPerDegreeLat,
    };
  }
  return {
    contextKey,
    x: null,
    z: null,
    yawDeg: null,
    centerLon: input.mapCenter.lon,
    centerLat: input.mapCenter.lat,
    metersPerDegreeLon: input.transform.metersPerDegreeLon,
    metersPerDegreeLat: input.transform.metersPerDegreeLat,
  };
}

/**
 * 2 つの角度（度）の最小差（0〜180°）を計算する
 */
export function computeAngularDiffDeg(a: number, b: number): number {
  const diff = Math.abs((((a - b) % 360) + 360) % 360);
  return diff > 180 ? 360 - diff : diff;
}

/**
 * 前回描画スナップショットからの変化に基づきミニマップを再描画すべきか判定する
 *
 * コンテキストキー（配置・回転・サイズ・レイヤー・経路・案内ステップ・速度バケット）が
 * 変化した場合、または水平移動 `>= 1.5m` / 方位変化 `>= 4.0°` の場合のみ `true` を返す。
 */
export function shouldRerenderVrMiniMap(
  prev: VrMiniMapRenderSnapshot | null,
  next: VrMiniMapRenderSnapshot,
): boolean {
  if (!prev) return true;
  if (prev.contextKey !== next.contextKey) return true;

  if (next.x !== null && next.z !== null) {
    if (prev.x === null || prev.z === null) return true;
    const moveDistM = Math.hypot(next.x - prev.x, next.z - prev.z);
    if (moveDistM >= VR_MINIMAP_MOVE_THRESHOLD_M) return true;

    if (next.yawDeg !== null || prev.yawDeg !== null) {
      if (next.yawDeg === null || prev.yawDeg === null) return true;
      if (
        computeAngularDiffDeg(next.yawDeg, prev.yawDeg) >=
        VR_MINIMAP_YAW_THRESHOLD_DEG
      ) {
        return true;
      }
    }
    return false;
  }

  if (prev.x !== null || prev.z !== null) return true;
  if (
    prev.centerLon === null ||
    prev.centerLat === null ||
    next.centerLon === null ||
    next.centerLat === null
  ) {
    return true;
  }
  const eastM = (next.centerLon - prev.centerLon) * next.metersPerDegreeLon;
  const northM = (next.centerLat - prev.centerLat) * next.metersPerDegreeLat;
  return Math.hypot(eastM, northM) >= VR_MINIMAP_MOVE_THRESHOLD_M;
}

/**
 * 可視状態・ピア状態に基づきミニマップ描画を実行すべきか判定する
 *
 * プレビュー非表示かつ（停止中 / SteamVR 未接続 / 手首非表示 / 非アクティブピア）の場合は `false`。
 */
export function shouldRenderVrMiniMapForState(
  input: VrMiniMapVisibilityGateInput,
): boolean {
  if (input.previewVisible) return true;
  if (!input.status.running || !input.status.steamvrConnected) return false;
  if (input.placement !== "headLocked" && !input.status.visible) return false;
  if (input.status.isActivePeer === false) return false;
  return true;
}

/** プレビュー更新の最小間隔（ミリ秒、最大 1 Hz） */
export const VR_PREVIEW_REFRESH_INTERVAL_MS = 1000;

/**
 * 可視状態と前回更新時刻からプレビュー更新を実行すべきか判定する
 */
export function shouldExecuteVrPreviewRefresh(input: {
  readonly previewVisible: boolean;
  readonly isRenderingPreview: boolean;
  readonly force: boolean;
  readonly elapsedMs: number;
}): boolean {
  if (!input.previewVisible || input.isRenderingPreview) return false;
  if (input.force) return true;
  return input.elapsedMs >= VR_PREVIEW_REFRESH_INTERVAL_MS;
}

/**
 * Raw RGBA ミニマップフレームを Tauri Raw IPC 用バイナリへパックする
 *
 * 形式（Little-Endian）: 先頭 8 バイト `[width: u32, height: u32]` ＋ RGBA8888 生バイト列。
 */
export function packMiniMapRawFrame(frame: {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8Array;
}): Uint8Array {
  const width = Math.trunc(frame.width);
  const height = Math.trunc(frame.height);
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0 ||
    width > VR_MINIMAP_MAX_DIMENSION_PX ||
    height > VR_MINIMAP_MAX_DIMENSION_PX
  ) {
    throw new Error(`ミニマップ寸法が不正です: ${width}x${height}`);
  }
  const expectedLen = width * height * 4;
  if (frame.rgba.byteLength !== expectedLen) {
    throw new Error(
      `ミニマップ RGBA バイト長が不正です (expected=${expectedLen}, actual=${frame.rgba.byteLength})`,
    );
  }
  const payload = new Uint8Array(VR_MINIMAP_RAW_HEADER_BYTES + expectedLen);
  const view = new DataView(payload.buffer);
  view.setUint32(0, width, true);
  view.setUint32(4, height, true);
  payload.set(frame.rgba, VR_MINIMAP_RAW_HEADER_BYTES);
  return payload;
}
