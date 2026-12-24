/** ナビゲーターのクラウド地図バンドル反映・カメラフィット・境界計算補助 */
import { computeGeoBoundsFromFeatures } from "@ankred/toolkit-machirun/geo";
import type {
  GeoBounds,
  GeoPoint,
  MapBasemapEntry,
  MapLayerSource,
  WorldBounds3D,
  WorldCoordinateTransform,
} from "@ankred/toolkit-machirun";
import type { CloudMapBundle } from "@ankred/toolkit-machirun/cloud";
import {
  applyCategoryChipLayerVisibility,
  applyInitialBasemapVisibility,
} from "../core/mapSearch.ts";
import type { SearchCategoryChipId } from "../core/mapSearch.ts";
import { estimateZoomForBounds } from "../core/mapSources.ts";
import {
  clampCenterToBounds,
  extractManifestWorldBounds,
  mergeReloadedLayerVisibility,
  resolveFitAllBounds,
  resolveManifestBasemaps,
  resolveMapMaxBounds,
  resolveNextBasemapId,
  resolveReloadViewportDecision,
} from "../core/mapViewport.ts";
import { buildTelemetryValidBounds } from "./navigatorRouting.ts";

/** クラウド地図バンドル反映結果 */
export interface PreparedCloudMapBundle {
  readonly layers: MapLayerSource[];
  readonly basemaps: MapBasemapEntry[];
  readonly activeBasemapId: string;
  readonly coordinateTransform: WorldCoordinateTransform;
  readonly activeWorldBounds: GeoBounds | null;
  readonly maxBounds: GeoBounds;
  readonly validBounds3D: WorldBounds3D;
  readonly mapCenter: GeoPoint;
  readonly mapZoom: number;
  readonly mapBearingDeg: number;
  readonly hasInitializedViewport: true;
  readonly initialFitBoundsPending: GeoBounds | null;
}

/** 取得したクラウド地図バンドルから状態更新に必要な派生値を算出する */
export function prepareLoadedCloudMapBundle(params: {
  readonly bundle: CloudMapBundle;
  readonly prevLayers: MapLayerSource[];
  readonly activeCategoryChipId: SearchCategoryChipId | null;
  readonly prevBasemapId: string;
  readonly isReload: boolean;
  readonly hasInitializedViewport: boolean;
  readonly preserveViewport?: boolean;
  readonly currentCenter: GeoPoint;
  readonly currentZoom: number;
  readonly currentBearingDeg: number;
}): PreparedCloudMapBundle {
  const { bundle } = params;
  const baseLayers = applyInitialBasemapVisibility(bundle.layers);
  const chipAppliedLayers = applyCategoryChipLayerVisibility(
    baseLayers,
    params.activeCategoryChipId,
  );
  const layers = mergeReloadedLayerVisibility(
    chipAppliedLayers,
    params.prevLayers,
    params.isReload,
  );
  const basemaps = resolveManifestBasemaps(bundle.manifest);
  const activeBasemapId = resolveNextBasemapId(
    basemaps,
    params.prevBasemapId,
    bundle.manifest.defaultBasemapId,
  );
  const manifestWorldBounds = extractManifestWorldBounds(bundle.manifest);
  const maxBounds = resolveMapMaxBounds(
    bundle.manifest.bounds,
    bundle.coordinateTransform,
    layers,
    manifestWorldBounds,
  );
  const validBounds3D = buildTelemetryValidBounds(
    manifestWorldBounds ?? maxBounds,
    bundle.coordinateTransform,
  );
  const initialBundleCenter =
    bundle.world?.defaultCenter ??
    (manifestWorldBounds
      ? {
          lon: (manifestWorldBounds.minLon + manifestWorldBounds.maxLon) * 0.5,
          lat: (manifestWorldBounds.minLat + manifestWorldBounds.maxLat) * 0.5,
        }
      : bundle.center);
  const viewportDecision = resolveReloadViewportDecision({
    hasInitializedViewport: params.hasInitializedViewport,
    preserveViewport: params.preserveViewport,
    current: {
      center: params.currentCenter,
      zoom: params.currentZoom,
      bearingDeg: params.currentBearingDeg,
    },
    bundleCenter: initialBundleCenter,
    bundleZoom: bundle.zoom,
    maxBounds,
  });
  return {
    layers,
    basemaps,
    activeBasemapId,
    coordinateTransform: bundle.coordinateTransform,
    activeWorldBounds: manifestWorldBounds ?? null,
    maxBounds,
    validBounds3D,
    mapCenter: viewportDecision.camera.center,
    mapZoom: viewportDecision.camera.zoom,
    mapBearingDeg: viewportDecision.camera.bearingDeg,
    hasInitializedViewport: viewportDecision.hasInitializedViewport,
    initialFitBoundsPending: viewportDecision.shouldFitInitialBounds
      ? maxBounds
      : null,
  };
}

/** 境界矩形に収まる中心座標とズームレベルを算出する */
export function computeFittedCamera(
  bounds: GeoBounds,
  maxBounds: GeoBounds,
  zoomOffset: number = 0,
): { readonly center: GeoPoint; readonly zoom: number } {
  return {
    center: clampCenterToBounds(
      {
        lon: (bounds.minLon + bounds.maxLon) * 0.5,
        lat: (bounds.minLat + bounds.maxLat) * 0.5,
      },
      maxBounds,
    ),
    zoom: Math.max(
      2,
      Math.min(
        18,
        Math.round((estimateZoomForBounds(bounds) + zoomOffset) * 10) / 10,
      ),
    ),
  };
}

/** 表示対象レイヤー群とワールド境界から「全体を表示」対象の境界矩形を算出する */
export function computeFitAllTargetBounds(
  layers: readonly MapLayerSource[],
  activeWorldBounds: GeoBounds | null,
  maxBounds: GeoBounds,
): GeoBounds {
  const visible = layers.filter((l) => l.visible);
  const target = visible.length > 0 ? visible : layers;
  const featureBounds = computeGeoBoundsFromFeatures(
    target.map((l) => l.collection),
  );
  return resolveFitAllBounds(activeWorldBounds, featureBounds, maxBounds);
}
