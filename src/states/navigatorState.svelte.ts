/** クラウド地図・レイヤー・経路探索・テーマ状態の一元管理 */

import {
  fetchCloudMapBundle,
  resolveFeatureNearestRoadNodeId,
} from "@ankred/toolkit-machirun/cloud";
import {
  computeGeoBoundsFromFeatures,
  worldToGeo,
} from "@ankred/toolkit-machirun/geo";
import { evaluateRouteProgress } from "@ankred/toolkit-machirun/routing";
import {
  getThemeModeIcon,
  getThemeModeLabel,
  ThemeController,
} from "@ankred/toolkit-ui/theme";
import type {
  GeoBounds,
  GeoPoint,
  MapBackgroundConfig,
  MapFeatureHit,
  MapLayerSource,
  PositionSnapshot,
  RoadGraph,
  RouteEndpointOption,
  RouteGuidanceStep,
  RoutePlan,
  RouteProgress,
  WorldCoordinateTransform,
} from "@ankred/toolkit-machirun";
import { CLOUD_MAP_CATALOG_URL } from "../core/cloudConfig.ts";
import {
  createFallbackCoordinateTransform,
  DEFAULT_GEO_BOUNDS,
  estimateZoomForBounds,
} from "../core/mapSources.ts";
import { findNavigatorRoute } from "../core/routingAdapter.ts";
import type { RouteEndpointCatalog } from "../core/types.ts";

const themeController = new ThemeController({
  storageKey: "machirun_navigator_theme_mode",
  defaultMode: "system",
  allowSystem: true,
});

const initialTransform = createFallbackCoordinateTransform(DEFAULT_GEO_BOUNDS);

let roadGraph: RoadGraph = { schemaVersion: 1, nodes: [], edges: [] };
const EMPTY_ENDPOINT_CATALOG: RouteEndpointCatalog = {
  options: [],
  coordinates: new Map(),
};

/** ナビゲーター全体のリアクティブ状態 */
export const navState = $state({
  loading: false,
  errorMessage: "",
  noticeMessage: "",
  activeTab: "map" as "map" | "info",
  worldName: "",
  manifestGeneratedAt: "",
  dataVersion: "",
  layers: [] as MapLayerSource[],
  layerSearchQuery: "",
  selectedHit: null as MapFeatureHit | null,
  background: { kind: "none" } as MapBackgroundConfig,
  coordinateTransform: initialTransform as WorldCoordinateTransform,
  mapCenter: {
    lon: (DEFAULT_GEO_BOUNDS.minLon + DEFAULT_GEO_BOUNDS.maxLon) * 0.5,
    lat: (DEFAULT_GEO_BOUNDS.minLat + DEFAULT_GEO_BOUNDS.maxLat) * 0.5,
  } as GeoPoint,
  mapZoom: 14,
  routeStartId: "",
  routeGoalId: "",
  routeEndpoints: [] as ReadonlyArray<RouteEndpointOption>,
  routePlan: null as RoutePlan | null,
  routeProgress: null as RouteProgress | null,
  currentPosition: null as PositionSnapshot | null,
  themeMode: themeController.mode,
  themeResolved: themeController.resolved,
});

/** テーマを初期化し、システム配色変更に追従する */
export function initializeNavigatorTheme(): void {
  const mode = themeController.restore();
  navState.themeMode = mode;
  navState.themeResolved = themeController.resolved;
  themeController.observeSystemTheme((nextMode, nextResolved) => {
    navState.themeMode = nextMode;
    navState.themeResolved = nextResolved;
  });
}

/** テーマモードを切り替える */
export function cycleNavigatorTheme(): void {
  const next = themeController.cycle();
  navState.themeMode = next.mode;
  navState.themeResolved = next.resolved;
}

/** 現在のテーマアイコン名 */
export function getNavigatorThemeIcon(): string {
  return getThemeModeIcon(navState.themeMode);
}

/** 現在のテーマ表示ラベル */
export function getNavigatorThemeLabel(): string {
  return getThemeModeLabel(navState.themeMode);
}

/** クラウドカタログから全レイヤー・道路グラフ・座標変換・初期視点を読み込む */
export async function loadCloudMap(): Promise<void> {
  if (navState.loading) return;
  navState.loading = true;
  navState.errorMessage = "";
  navState.noticeMessage = "";

  try {
    const bundle = await fetchCloudMapBundle({
      catalogUrl: CLOUD_MAP_CATALOG_URL,
    });
    roadGraph = bundle.roadGraph;
    navState.layers = [...bundle.layers];
    navState.background = { kind: "none" };
    navState.coordinateTransform = bundle.coordinateTransform;
    navState.routeEndpoints = [...bundle.routeEndpoints];
    navState.mapCenter = bundle.center;
    navState.mapZoom = bundle.zoom;
    navState.worldName = bundle.world?.name ?? "";
    navState.dataVersion = bundle.manifest.dataVersion ?? "";
    navState.manifestGeneratedAt = bundle.manifest.generatedAt;
    navState.selectedHit = null;
    navState.routeStartId = "";
    navState.routeGoalId = "";
    navState.routePlan = null;
    navState.routeProgress = null;
  } catch {
    navState.errorMessage =
      "地図データを読み込めませんでした。通信状態を確認のうえ、再試行してください。";
  } finally {
    navState.loading = false;
  }
}

/** レイヤーの表示状態を切り替える */
export function setLayerVisible(layerId: string, visible: boolean): void {
  const idx = navState.layers.findIndex((layer) => layer.entry.id === layerId);
  const target = idx >= 0 ? navState.layers[idx] : undefined;
  if (target) {
    navState.layers[idx] = { ...target, visible };
  }
}

/** 表示中の全レイヤーが収まるようビューポートをフィットする */
export function fitAllVisibleLayers(): void {
  const visible = navState.layers.filter((l) => l.visible);
  const target = visible.length > 0 ? visible : navState.layers;
  const bounds =
    computeGeoBoundsFromFeatures(target.map((l) => l.collection)) ??
    DEFAULT_GEO_BOUNDS;
  fitCameraToBounds(bounds);
}

/**
 * 選択中地物の最寄り道路ノードを出発地または目的地へ設定する
 *
 * 出発地・目的地の両方が揃った場合は即座に経路探索を実行する。
 */
export function assignRouteEndpointFromHit(
  hit: MapFeatureHit,
  role: "start" | "goal",
): void {
  const transform = $state.snapshot(
    navState.coordinateTransform,
  ) as WorldCoordinateTransform;
  const nodeId = resolveFeatureNearestRoadNodeId(
    hit.feature,
    roadGraph,
    transform,
  );
  if (!nodeId) {
    navState.noticeMessage =
      "この地点の近くに案内できる道路が見つかりませんでした。";
    return;
  }

  if (!navState.routeEndpoints.some((item) => item.id === nodeId)) {
    const label = hit.feature.properties.name?.trim() || "選択地点";
    navState.routeEndpoints = [
      {
        id: nodeId,
        label,
        ...(hit.feature.properties.category
          ? { category: hit.feature.properties.category }
          : {}),
      },
      ...navState.routeEndpoints,
    ];
  }

  if (role === "start") {
    navState.routeStartId = nodeId;
  } else {
    navState.routeGoalId = nodeId;
  }

  navState.noticeMessage = "";
  if (navState.routeStartId && navState.routeGoalId) {
    runRouteSearch(navState.routeStartId, navState.routeGoalId);
  }
}

/** 経路を探索して結果を反映する */
export function runRouteSearch(startId: string, goalId: string): void {
  if (startId && goalId && startId === goalId) {
    navState.routePlan = null;
    navState.routeProgress = null;
    navState.noticeMessage = "出発地と目的地には別の地点を選択してください。";
    return;
  }

  const plan = findNavigatorRoute(
    roadGraph,
    EMPTY_ENDPOINT_CATALOG,
    startId,
    goalId,
    navState.currentPosition?.yawDeg,
  );
  if (!plan) {
    navState.routePlan = null;
    navState.routeProgress = null;
    navState.noticeMessage =
      roadGraph.edges.length === 0
        ? "経路案内用の道路データが読み込まれていません。"
        : "指定された 2 地点間の経路が見つかりませんでした。";
    return;
  }
  navState.routePlan = plan;
  navState.noticeMessage = "";
  const transform = $state.snapshot(
    navState.coordinateTransform,
  ) as WorldCoordinateTransform;
  const routeBounds = computeRouteGeoBounds(plan, transform);
  if (routeBounds) {
    fitCameraToBounds(routeBounds, -0.3);
  }
  updateRouteProgressFromCurrentPosition();
}

/** 経路をクリアする */
export function clearActiveRoute(): void {
  navState.routePlan = null;
  navState.routeProgress = null;
}

/** 案内ステップ位置へ地図中心を移動する */
export function focusRouteStep(step: RouteGuidanceStep): void {
  const transform = $state.snapshot(
    navState.coordinateTransform,
  ) as WorldCoordinateTransform;
  const dx = step.point.x - transform.originX;
  const dzRaw = step.point.z - transform.originZ;
  const dz = transform.invertZ ? -dzRaw : dzRaw;
  const rad = ((transform.rotationDeg ?? 0) * Math.PI) / 180;
  const rx = dx * Math.cos(rad) - dz * Math.sin(rad);
  const rz = dx * Math.sin(rad) + dz * Math.cos(rad);
  navState.mapCenter = {
    lon: transform.originLon + rx / transform.metersPerDegreeLon,
    lat: transform.originLat + rz / transform.metersPerDegreeLat,
  };
  navState.mapZoom = Math.max(navState.mapZoom, 16);
}

/** 現在地スナップショットを更新し、経路進行状況を再評価する */
export function applyCurrentPositionSnapshot(
  snapshot: PositionSnapshot | null,
): void {
  navState.currentPosition = snapshot;
  updateRouteProgressFromCurrentPosition();
}

function fitCameraToBounds(bounds: GeoBounds, zoomOffset: number = 0): void {
  navState.mapCenter = {
    lon: (bounds.minLon + bounds.maxLon) * 0.5,
    lat: (bounds.minLat + bounds.maxLat) * 0.5,
  };
  navState.mapZoom = Math.max(
    2,
    Math.min(
      18,
      Math.round((estimateZoomForBounds(bounds) + zoomOffset) * 10) / 10,
    ),
  );
}

function computeRouteGeoBounds(
  plan: RoutePlan,
  transform: WorldCoordinateTransform,
): GeoBounds | null {
  if (plan.points.length === 0) return null;
  let minLon = Number.POSITIVE_INFINITY;
  let maxLon = Number.NEGATIVE_INFINITY;
  let minLat = Number.POSITIVE_INFINITY;
  let maxLat = Number.NEGATIVE_INFINITY;
  for (const pt of plan.points) {
    const geo = worldToGeo(pt, transform);
    if (!Number.isFinite(geo.lon) || !Number.isFinite(geo.lat)) continue;
    if (geo.lon < minLon) minLon = geo.lon;
    if (geo.lon > maxLon) maxLon = geo.lon;
    if (geo.lat < minLat) minLat = geo.lat;
    if (geo.lat > maxLat) maxLat = geo.lat;
  }
  if (!Number.isFinite(minLon) || !Number.isFinite(minLat)) return null;
  return { minLon, minLat, maxLon, maxLat };
}

function updateRouteProgressFromCurrentPosition(): void {
  if (!navState.routePlan || !navState.currentPosition) {
    navState.routeProgress = null;
    return;
  }
  const plan = $state.snapshot(navState.routePlan) as RoutePlan;
  const pos = navState.currentPosition;
  navState.routeProgress = evaluateRouteProgress(
    { x: pos.x, y: pos.y, z: pos.z },
    plan,
  );
}
