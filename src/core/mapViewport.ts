/** 地図境界（maxBounds）・背景切替・視点保持・向き切替の純粋ヘルパーモジュール */

import {
  computeGeoBoundsFromFeatures,
  geoToWorld,
  worldToGeo,
} from "@ankred/toolkit-machirun/geo";
import { resolveActiveBasemapId } from "@ankred/toolkit-machirun/layers";
import type {
  GeoBounds,
  GeoPoint,
  MapBasemapEntry,
  MapLayerSource,
  MapManifestV2,
  MapOrientationMode,
  PositionSnapshot,
  WorldBounds3D,
  WorldCoordinateTransform,
} from "@ankred/toolkit-machirun";
import { DEFAULT_GEO_BOUNDS, DEFAULT_WORLD_CENTER } from "./mapSources.ts";

const TELEMETRY_BOUNDS_MARGIN_M = 50;
const TELEMETRY_MIN_Y_M = -60;
const TELEMETRY_MAX_Y_M = 450;

/** 地理境界と座標変換からテレメトリ越境防止用の 3D ワールド境界を算出する */
export function buildTelemetryValidBounds(
  geoBounds: GeoBounds,
  transform: WorldCoordinateTransform,
): WorldBounds3D {
  const sw = geoToWorld(
    { lon: geoBounds.minLon, lat: geoBounds.minLat },
    transform,
  );
  const ne = geoToWorld(
    { lon: geoBounds.maxLon, lat: geoBounds.maxLat },
    transform,
  );
  return {
    minX: Math.min(sw.x, ne.x) - TELEMETRY_BOUNDS_MARGIN_M,
    maxX: Math.max(sw.x, ne.x) + TELEMETRY_BOUNDS_MARGIN_M,
    minZ: Math.min(sw.z, ne.z) - TELEMETRY_BOUNDS_MARGIN_M,
    maxZ: Math.max(sw.z, ne.z) + TELEMETRY_BOUNDS_MARGIN_M,
    minY: TELEMETRY_MIN_Y_M,
    maxY: TELEMETRY_MAX_Y_M,
  };
}

/** マニフェストに bounds が無い場合の町林市デフォルト半幅（メートル、3000m×3000m） */
export const DEFAULT_WORLD_HALF_SPAN_M = 1500;

/** パン制限の外側余白比率（`MapCanvas` 既定値と一致） */
export const DEFAULT_BOUNDS_PADDING_RATIO = 0.15;

/** 地図カメラ状態（中心・倍率・回転角） */
export interface MapCameraState {
  /** 中心地理座標 */
  readonly center: GeoPoint;
  /** ズームレベル */
  readonly zoom: number;
  /** 時計回り回転角（度） */
  readonly bearingDeg: number;
}

/** 地図再読込時の視点決定入力 */
export interface ReloadViewportInput {
  /** 初回カメラ初期化が完了済みか */
  readonly hasInitializedViewport: boolean;
  /** 呼出側が明示的に視点保持を要求したか（既定: 初回以外は保持） */
  readonly preserveViewport?: boolean;
  /** 現在のカメラ状態 */
  readonly current: MapCameraState;
  /** 取得バンドルが提案する初期カメラ状態 */
  readonly bundleCenter: GeoPoint;
  /** 取得バンドルが提案する初期ズーム */
  readonly bundleZoom: number;
  /** 解決済み最大境界 */
  readonly maxBounds: GeoBounds;
}

/** 地図再読込時の視点決定結果 */
export interface ReloadViewportDecision {
  /** 適用後のカメラ状態 */
  readonly camera: MapCameraState;
  /** 初回フィットを実行すべきか */
  readonly shouldFitInitialBounds: boolean;
  /** 再読込後の初期化済みフラグ */
  readonly hasInitializedViewport: true;
}

/** 向き切替操作の計算結果 */
export interface OrientationToggleResult {
  /** 切替後の向きモード */
  readonly orientationMode: MapOrientationMode;
  /** 切替後の時計回り回転角（度） */
  readonly bearingDeg: number;
}

const MAX_MERCATOR_LAT = 85.0511287798066;

/**
 * 角度を `[0, 360)` 度へ正規化する
 *
 * @param deg 入力角度（度）
 * @returns 正規化済み角度（度）
 */
export function wrapHeadingDeg(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

/**
 * `GeoBounds` が有限かつ正の面積を持つ有効境界か判定する
 *
 * @param bounds 判定対象の地理境界
 * @returns 有効であれば `true`
 */
export function isUsableGeoBounds(
  bounds: GeoBounds | undefined | null,
): bounds is GeoBounds {
  if (!bounds) return false;
  return (
    Number.isFinite(bounds.minLon) &&
    Number.isFinite(bounds.maxLon) &&
    Number.isFinite(bounds.minLat) &&
    Number.isFinite(bounds.maxLat) &&
    bounds.minLon < bounds.maxLon &&
    bounds.minLat < bounds.maxLat
  );
}

/**
 * マニフェストから有効な `worldBounds`（存在する場合）を型安全に抽出する
 *
 * `@ankred/toolkit-machirun` の型定義が `worldBounds` を未公開の版でも
 * ランタイム・型ともに安全に参照できるようナローイングして検証する。
 *
 * @param manifest 地図マニフェスト
 * @returns 有効な `GeoBounds`（未定義・不正時は `undefined`）
 */
export function extractManifestWorldBounds(
  manifest: MapManifestV2 | null | undefined,
): GeoBounds | undefined {
  if (!manifest || !("worldBounds" in manifest)) return undefined;
  const candidate = (manifest as { readonly worldBounds?: unknown })
    .worldBounds;
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
    return undefined;
  }
  const obj = candidate as Record<string, unknown>;
  if (
    typeof obj.minLon !== "number" ||
    typeof obj.minLat !== "number" ||
    typeof obj.maxLon !== "number" ||
    typeof obj.maxLat !== "number"
  ) {
    return undefined;
  }
  const bounds: GeoBounds = {
    minLon: obj.minLon,
    minLat: obj.minLat,
    maxLon: obj.maxLon,
    maxLat: obj.maxLat,
  };
  return isUsableGeoBounds(bounds) ? bounds : undefined;
}

/**
 * マニフェストの基準境界を解決する（`worldBounds` を地物 AABB `bounds` より優先）
 *
 * @param manifest 地図マニフェスト
 * @returns 優先基準となる有効な `GeoBounds`（いずれも無い場合は `undefined`）
 */
export function resolveManifestPrimaryBounds(
  manifest: MapManifestV2 | null | undefined,
): GeoBounds | undefined {
  const worldBounds = extractManifestWorldBounds(manifest);
  if (worldBounds) return worldBounds;
  if (manifest && isUsableGeoBounds(manifest.bounds)) {
    return manifest.bounds;
  }
  return undefined;
}

/**
 * 「全体を表示」操作でフィットすべき基準境界を解決する
 *
 * `worldBounds` が存在する場合は地物 AABB より優先し、無い場合は
 * 地物境界 → `maxBounds` の順でフォールバックする。
 *
 * @param worldBounds マニフェスト定義のワールド全体境界（省略可）
 * @param featureBounds 表示対象レイヤーの地物 AABB（省略可）
 * @param maxBounds 解決済み最大境界
 * @returns フィット対象の `GeoBounds`
 */
export function resolveFitAllBounds(
  worldBounds: GeoBounds | undefined | null,
  featureBounds: GeoBounds | null,
  maxBounds: GeoBounds,
): GeoBounds {
  if (isUsableGeoBounds(worldBounds)) {
    return worldBounds;
  }
  if (isUsableGeoBounds(featureBounds)) {
    return featureBounds;
  }
  return maxBounds;
}

/**
 * ワールド中心座標を基準とする正方形（既定 3000m×3000m）の地理境界を算出する
 *
 * 既定中心は原点 `(0, 0)` ではなく町林市の実ワールド測量中心 `DEFAULT_WORLD_CENTER`
 * （`(-1049.0, -939.8)`）とし、`DEFAULT_GEO_BOUNDS` と整合させる。
 *
 * @param transform 座標変換パラメータ
 * @param halfSpanM 中心からの半幅（メートル、既定 `1500`）
 * @param centerWorld 正方形の中心ワールド座標（既定 `DEFAULT_WORLD_CENTER`）
 * @returns 正方形を包含する地理境界
 */
export function createWorldSquareGeoBounds(
  transform: WorldCoordinateTransform,
  halfSpanM: number = DEFAULT_WORLD_HALF_SPAN_M,
  centerWorld: {
    readonly x: number;
    readonly z: number;
  } = DEFAULT_WORLD_CENTER,
): GeoBounds {
  const span =
    Number.isFinite(halfSpanM) && halfSpanM > 0
      ? halfSpanM
      : DEFAULT_WORLD_HALF_SPAN_M;
  const cx = Number.isFinite(centerWorld.x)
    ? centerWorld.x
    : DEFAULT_WORLD_CENTER.x;
  const cz = Number.isFinite(centerWorld.z)
    ? centerWorld.z
    : DEFAULT_WORLD_CENTER.z;
  const corners = [
    worldToGeo({ x: cx - span, y: 0, z: cz - span }, transform),
    worldToGeo({ x: cx + span, y: 0, z: cz - span }, transform),
    worldToGeo({ x: cx + span, y: 0, z: cz + span }, transform),
    worldToGeo({ x: cx - span, y: 0, z: cz + span }, transform),
  ];
  let minLon = Number.POSITIVE_INFINITY;
  let maxLon = Number.NEGATIVE_INFINITY;
  let minLat = Number.POSITIVE_INFINITY;
  let maxLat = Number.NEGATIVE_INFINITY;
  for (const pt of corners) {
    if (!Number.isFinite(pt.lon) || !Number.isFinite(pt.lat)) continue;
    if (pt.lon < minLon) minLon = pt.lon;
    if (pt.lon > maxLon) maxLon = pt.lon;
    if (pt.lat < minLat) minLat = pt.lat;
    if (pt.lat > maxLat) maxLat = pt.lat;
  }
  if (!Number.isFinite(minLon) || minLon >= maxLon || minLat >= maxLat) {
    return DEFAULT_GEO_BOUNDS;
  }
  return { minLon, minLat, maxLon, maxLat };
}

/**
 * 地図のパン・ズーム制限に用いる `maxBounds` を解決する
 *
 * 優先順位: 有効な `worldBounds` → マニフェストの有効な `bounds`（地物 AABB）→
 * 町林市実ワールド測量範囲 `DEFAULT_GEO_BOUNDS`。
 * 読み込み済みレイヤーの地物境界が基準範囲の外側へはみ出す場合のみ包含拡張し、
 * データ欠けを防ぎつつ過度なズームアウトを抑止する。
 *
 * @param manifestBounds マニフェスト定義の境界（省略可）
 * @param _transform 座標変換パラメータ（既存シグネチャ互換のため保持）
 * @param layers 読み込み済みレイヤー一覧
 * @param worldBounds マニフェスト定義のワールド全体境界（省略可・`manifestBounds` より優先）
 * @returns 解決済み `GeoBounds`
 */
export function resolveMapMaxBounds(
  manifestBounds: GeoBounds | undefined,
  _transform: WorldCoordinateTransform,
  layers: readonly MapLayerSource[],
  worldBounds?: GeoBounds,
): GeoBounds {
  const baseBounds = isUsableGeoBounds(worldBounds)
    ? worldBounds
    : isUsableGeoBounds(manifestBounds)
      ? manifestBounds
      : DEFAULT_GEO_BOUNDS;

  const featureBounds =
    layers.length > 0
      ? computeGeoBoundsFromFeatures(layers.map((layer) => layer.collection))
      : null;

  if (
    !featureBounds ||
    !Number.isFinite(featureBounds.minLon) ||
    !Number.isFinite(featureBounds.maxLon) ||
    !Number.isFinite(featureBounds.minLat) ||
    !Number.isFinite(featureBounds.maxLat) ||
    featureBounds.minLon > featureBounds.maxLon ||
    featureBounds.minLat > featureBounds.maxLat
  ) {
    return baseBounds;
  }

  return {
    minLon: Math.min(baseBounds.minLon, featureBounds.minLon),
    minLat: Math.min(baseBounds.minLat, featureBounds.minLat),
    maxLon: Math.max(baseBounds.maxLon, featureBounds.maxLon),
    maxLat: Math.max(baseBounds.maxLat, featureBounds.maxLat),
  };
}

/**
 * 中心地理座標を `maxBounds`（＋外側余白比率）の範囲内へクランプする
 *
 * @param center 現在の中心地理座標
 * @param maxBounds 制限境界
 * @param paddingRatio 外側余白比率（既定 `0.15`）
 * @returns クランプ済み中心座標
 */
export function clampCenterToBounds(
  center: GeoPoint,
  maxBounds: GeoBounds,
  paddingRatio: number = DEFAULT_BOUNDS_PADDING_RATIO,
): GeoPoint {
  const ratio = Number.isFinite(paddingRatio) ? Math.max(0, paddingRatio) : 0;
  const padLon = Math.max(0, (maxBounds.maxLon - maxBounds.minLon) * ratio);
  const padLat = Math.max(0, (maxBounds.maxLat - maxBounds.minLat) * ratio);
  const minLon = Math.max(-180, maxBounds.minLon - padLon);
  const maxLon = Math.min(180, maxBounds.maxLon + padLon);
  const minLat = Math.max(-MAX_MERCATOR_LAT, maxBounds.minLat - padLat);
  const maxLat = Math.min(MAX_MERCATOR_LAT, maxBounds.maxLat + padLat);
  const fallbackLon = (minLon + maxLon) * 0.5;
  const fallbackLat = (minLat + maxLat) * 0.5;
  const lon = Number.isFinite(center.lon)
    ? Math.min(maxLon, Math.max(minLon, center.lon))
    : fallbackLon;
  const lat = Number.isFinite(center.lat)
    ? Math.min(maxLat, Math.max(minLat, center.lat))
    : fallbackLat;
  return { lon, lat, ...(center.alt !== undefined ? { alt: center.alt } : {}) };
}

/**
 * マニフェストから切替可能な背景レイヤー定義一覧を解決する
 *
 * `manifest.basemaps` を優先し、空の場合は旧形式 `manifest.tiles` を XYZ 背景へ変換する。
 *
 * @param manifest 正規化済みマニフェスト v2
 * @returns 背景レイヤー定義一覧
 */
export function resolveManifestBasemaps(
  manifest: MapManifestV2,
): MapBasemapEntry[] {
  if (manifest.basemaps && manifest.basemaps.length > 0) {
    return [...manifest.basemaps];
  }
  if (!manifest.tiles || manifest.tiles.length === 0) {
    return [];
  }
  return manifest.tiles.map((tile, idx) => ({
    id: tile.id,
    label: tile.name,
    kind: "xyz" as const,
    url: tile.tileUrlTemplate,
    minZoom: tile.minZoom,
    maxZoom: tile.maxZoom,
    ...(tile.bounds ? { bounds: tile.bounds } : {}),
    ...(tile.tileSize ? { tileSize: tile.tileSize } : {}),
    ...(idx === 0 ? { isDefault: true } : {}),
  }));
}

/**
 * 再読込後のアクティブ背景 ID を既存選択優先で解決する
 *
 * @param basemaps 新しい背景レイヤー定義一覧
 * @param currentActiveId 現在の選択 ID
 * @param manifestDefaultId マニフェスト既定 ID
 * @returns 解決済み背景 ID
 */
export function resolveNextBasemapId(
  basemaps: readonly MapBasemapEntry[],
  currentActiveId: string,
  manifestDefaultId?: string,
): string {
  if (
    currentActiveId &&
    basemaps.some((entry) => entry.id === currentActiveId)
  ) {
    return currentActiveId;
  }
  return resolveActiveBasemapId(basemaps, manifestDefaultId);
}

/**
 * 地図データ再読込時に視点をリセットするか保持するかを判定する
 *
 * 初回読込時のみ初期視点・`fitToBounds` を許可し、2 回目以降または
 * `preserveViewport: true` 時は `center` / `zoom` / `bearingDeg` を一切リセットしない。
 *
 * @param input 再読込判定入力
 * @returns カメラ適用結果
 */
export function resolveReloadViewportDecision(
  input: ReloadViewportInput,
): ReloadViewportDecision {
  const shouldPreserve =
    input.preserveViewport === true || input.hasInitializedViewport;
  if (shouldPreserve) {
    return {
      camera: {
        center: clampCenterToBounds(input.current.center, input.maxBounds),
        zoom: input.current.zoom,
        bearingDeg: input.current.bearingDeg,
      },
      shouldFitInitialBounds: false,
      hasInitializedViewport: true,
    };
  }
  return {
    camera: {
      center: clampCenterToBounds(input.bundleCenter, input.maxBounds),
      zoom: input.bundleZoom,
      bearingDeg: 0,
    },
    shouldFitInitialBounds: true,
    hasInitializedViewport: true,
  };
}

/**
 * 地図再読込後にレイヤーの可視状態を引き継ぐ
 *
 * 初回読込時（既存レイヤーが空）はベースマップ既定可視性を適用し、
 * 2 回目以降は同名レイヤー ID のユーザー手動 ON/OFF 状態を保持する。
 *
 * @param nextLayers 再取得・初期可視化適用済みの新レイヤー配列
 * @param prevLayers 再取得前のレイヤー配列
 * @param preserveVisibility 既存可視状態を引き継ぐか
 * @returns 可視状態反映後のレイヤー配列
 */
export function mergeReloadedLayerVisibility(
  nextLayers: readonly MapLayerSource[],
  prevLayers: readonly MapLayerSource[],
  preserveVisibility: boolean,
): MapLayerSource[] {
  if (!preserveVisibility || prevLayers.length === 0) {
    return [...nextLayers];
  }
  const prevMap = new Map<string, boolean>();
  for (const layer of prevLayers) {
    prevMap.set(layer.entry.id, layer.visible);
  }
  return nextLayers.map((layer) => {
    const prevVisible = prevMap.get(layer.entry.id);
    if (prevVisible === undefined || prevVisible === layer.visible) {
      return layer;
    }
    return { ...layer, visible: prevVisible };
  });
}

/**
 * 地図向きモード（北が上 / 進行方向が上）切替後のモードと回転角を算出する
 *
 * `followPosition` は独立した状態として保持し、`MapCanvas` 側のボタン挙動と一致させる。
 *
 * @param currentMode 現在の向きモード
 * @param currentBearingDeg 現在の回転角（度）
 * @param currentPosition 現在地スナップショット（未取得時は `null`）
 * @returns 切替後の向きモードと回転角
 */
export function computeOrientationToggle(
  currentMode: MapOrientationMode,
  currentBearingDeg: number,
  currentPosition: PositionSnapshot | null,
): OrientationToggleResult {
  if (currentMode === "heading-up") {
    return {
      orientationMode: "north-up",
      bearingDeg: 0,
    };
  }
  const yaw = currentPosition?.yawDeg;
  return {
    orientationMode: "heading-up",
    bearingDeg:
      yaw !== undefined && Number.isFinite(yaw)
        ? wrapHeadingDeg(yaw)
        : currentBearingDeg,
  };
}

/**
 * ワールド境界座標へ地理座標を変換し、境界内か判定する（テスト補助・診断用）
 */
export function isPointWithinGeoBounds(
  point: GeoPoint,
  bounds: GeoBounds,
  transform?: WorldCoordinateTransform,
): boolean {
  if (transform) {
    const w = geoToWorld(point, transform);
    if (!Number.isFinite(w.x) || !Number.isFinite(w.z)) return false;
  }
  return (
    point.lon >= bounds.minLon &&
    point.lon <= bounds.maxLon &&
    point.lat >= bounds.minLat &&
    point.lat <= bounds.maxLat
  );
}
