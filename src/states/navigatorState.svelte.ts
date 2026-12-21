/** クラウド地図・検索駆動表示・マルチモーダル経路案内・テーマ状態の一元管理 */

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
  GeoPosition,
  MapBackgroundConfig,
  MapFeatureHit,
  MapLayerSource,
  MapOrientationMode,
  MapSearchResult,
  PositionSnapshot,
  RoadGraph,
  RouteEndpointOption,
  RouteGuidanceStep,
  RoutePlan,
  RouteProgress,
  TravelMode,
  WorldCoordinateTransform,
} from "@ankred/toolkit-machirun";
import { CLOUD_MAP_CATALOG_URL } from "../core/cloudConfig.ts";
import {
  applyCategoryChipLayerVisibility,
  applyInitialBasemapVisibility,
  runNavigatorPlaceSearch,
  selectHighlightedSearchResults,
} from "../core/mapSearch.ts";
import type { SearchCategoryChipId } from "../core/mapSearch.ts";
import {
  createFallbackCoordinateTransform,
  DEFAULT_GEO_BOUNDS,
  estimateZoomForBounds,
} from "../core/mapSources.ts";
import { AutoRerouteMonitor } from "../core/navigationMonitor.ts";
import {
  CURRENT_POSITION_ENDPOINT_ID,
  findNavigatorRoute,
  selectTransitLayers,
} from "../core/routingAdapter.ts";
import type { RouteEndpointCatalog } from "../core/types.ts";
import { nextOrientationMode, nextTravelMode } from "../core/vrOverlay.ts";
import type { NavigatorVrActionId } from "../core/vrOverlay.ts";

const themeController = new ThemeController({
  storageKey: "machirun_navigator_theme_mode",
  defaultMode: "system",
  allowSystem: true,
});

const initialTransform = createFallbackCoordinateTransform(DEFAULT_GEO_BOUNDS);
const rerouteMonitor = new AutoRerouteMonitor();
const transformListeners = new Set<
  (transform: WorldCoordinateTransform) => void
>();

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
  rerouteNotice: "",
  activeTab: "map" as "map" | "info",
  worldName: "",
  manifestGeneratedAt: "",
  dataVersion: "",
  layers: [] as MapLayerSource[],
  placeSearchQuery: "",
  activeCategoryChipId: null as SearchCategoryChipId | null,
  selectedHit: null as MapFeatureHit | null,
  background: { kind: "none" } as MapBackgroundConfig,
  coordinateTransform: initialTransform as WorldCoordinateTransform,
  mapCenter: {
    lon: (DEFAULT_GEO_BOUNDS.minLon + DEFAULT_GEO_BOUNDS.maxLon) * 0.5,
    lat: (DEFAULT_GEO_BOUNDS.minLat + DEFAULT_GEO_BOUNDS.maxLat) * 0.5,
  } as GeoPoint,
  mapZoom: 14,
  mapBearingDeg: 0,
  orientationMode: "north-up" as MapOrientationMode,
  followPosition: false,
  travelMode: "driving" as TravelMode,
  routeStartId: "",
  routeGoalId: "",
  routeStartPinnedByUser: false,
  routeEndpoints: [] as ReadonlyArray<RouteEndpointOption>,
  routePlan: null as RoutePlan | null,
  routeProgress: null as RouteProgress | null,
  currentPosition: null as PositionSnapshot | null,
  themeMode: themeController.mode,
  themeResolved: themeController.resolved,
});

/**
 * 座標変換パラメータ更新時の購読コールバックを登録する
 *
 * 登録直後に現在値で 1 回呼び出し、解除関数を返す。
 */
export function onCoordinateTransformChange(
  listener: (transform: WorldCoordinateTransform) => void,
): () => void {
  transformListeners.add(listener);
  listener(
    $state.snapshot(navState.coordinateTransform) as WorldCoordinateTransform,
  );
  return () => {
    transformListeners.delete(listener);
  };
}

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
  navState.rerouteNotice = "";

  try {
    const bundle = await fetchCloudMapBundle({
      catalogUrl: CLOUD_MAP_CATALOG_URL,
    });
    roadGraph = bundle.roadGraph;
    const baseLayers = applyInitialBasemapVisibility(bundle.layers);
    navState.layers = applyCategoryChipLayerVisibility(
      baseLayers,
      navState.activeCategoryChipId,
    );
    navState.background = { kind: "none" };
    navState.coordinateTransform = bundle.coordinateTransform;
    for (const listener of transformListeners) {
      listener(bundle.coordinateTransform);
    }
    navState.routeEndpoints = [...bundle.routeEndpoints];
    navState.mapCenter = bundle.center;
    navState.mapZoom = bundle.zoom;
    navState.mapBearingDeg = 0;
    navState.worldName = bundle.world?.name ?? "";
    navState.dataVersion = bundle.manifest.dataVersion ?? "";
    navState.manifestGeneratedAt = bundle.manifest.generatedAt;
    navState.selectedHit = null;
    navState.routeStartId =
      navState.currentPosition && !navState.routeStartPinnedByUser
        ? CURRENT_POSITION_ENDPOINT_ID
        : "";
    navState.routeGoalId = "";
    navState.routePlan = null;
    navState.routeProgress = null;
    rerouteMonitor.reset();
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

/** ワンタップカテゴリチップを切り替える（`bus-transit` は `bus-route` レイヤー可視性に連動） */
export function toggleCategoryChip(chipId: SearchCategoryChipId): void {
  const nextId = navState.activeCategoryChipId === chipId ? null : chipId;
  navState.activeCategoryChipId = nextId;
  navState.layers = applyCategoryChipLayerVisibility(navState.layers, nextId);
}

/** 検索条件（文字列・カテゴリチップ）をまとめてクリアする */
export function clearPlaceSearch(): void {
  navState.placeSearchQuery = "";
  navState.activeCategoryChipId = null;
  navState.layers = applyCategoryChipLayerVisibility(navState.layers, null);
}

/** 現在の検索クエリ・アクティブチップに対する全レイヤー横断検索結果を返す */
export function computePlaceSearchResults(): MapSearchResult[] {
  const refPoint = resolveSearchReferencePoint();
  return runNavigatorPlaceSearch(
    navState.layers,
    navState.placeSearchQuery,
    navState.activeCategoryChipId,
    refPoint,
  );
}

/** 地図ピン強調表示用の検索結果一覧を返す */
export function computeHighlightedSearchResults(
  results: readonly MapSearchResult[],
): MapSearchResult[] {
  return selectHighlightedSearchResults(results, navState.activeCategoryChipId);
}

/** 検索結果をクリックした際にズームして詳細シートを開く */
export function focusSearchResult(result: MapSearchResult): void {
  navState.followPosition = false;
  navState.selectedHit = {
    layerId: result.layerId,
    feature: result.feature,
    distancePx: 0,
    geometryType: result.feature.geometry.type,
  };
  navState.mapCenter = { lon: result.center[0], lat: result.center[1] };
  navState.mapZoom = Math.max(navState.mapZoom, 16.5);
}

/** 表示中の全レイヤーが収まるようビューポートをフィットする */
export function fitAllVisibleLayers(): void {
  navState.followPosition = false;
  const visible = navState.layers.filter((l) => l.visible);
  const target = visible.length > 0 ? visible : navState.layers;
  const bounds =
    computeGeoBoundsFromFeatures(target.map((l) => l.collection)) ??
    DEFAULT_GEO_BOUNDS;
  fitCameraToBounds(bounds);
}

/** 地図回転追従モード（北が上 / 進行方向が上）を切り替える */
export function toggleOrientationMode(): void {
  const next = nextOrientationMode(navState.orientationMode);
  navState.orientationMode = next;
  if (next === "north-up") {
    navState.mapBearingDeg = 0;
  } else if (navState.currentPosition) {
    navState.followPosition = true;
  }
}

/** 移動手段モードを設定し、起終点が揃っている場合は即座に再探索する */
export function setTravelMode(mode: TravelMode): void {
  if (navState.travelMode === mode) return;
  navState.travelMode = mode;
  if (navState.routeStartId && navState.routeGoalId) {
    runRouteSearch(navState.routeStartId, navState.routeGoalId);
  }
}

/** 移動手段モードを循環切替する（VR オーバーレイ操作用） */
export function cycleTravelMode(): void {
  setTravelMode(nextTravelMode(navState.travelMode));
}

/**
 * 選択中地物の最寄り道路ノードを出発地または目的地へ設定する
 *
 * 現在地が取得済みかつ出発地未固定の場合、目的地指定のみでも現在地から即座に経路探索する。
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
    navState.routeStartPinnedByUser = true;
  } else {
    navState.routeGoalId = nodeId;
    if (navState.currentPosition && !navState.routeStartPinnedByUser) {
      navState.routeStartId = CURRENT_POSITION_ENDPOINT_ID;
    }
  }

  navState.noticeMessage = "";
  if (navState.routeStartId && navState.routeGoalId) {
    runRouteSearch(navState.routeStartId, navState.routeGoalId);
  }
}

/** 現在の目的地の表示ラベルを取得する */
export function getActiveDestinationLabel(): string {
  if (!navState.routeGoalId) return "";
  if (navState.routeGoalId === CURRENT_POSITION_ENDPOINT_ID) return "現在地";
  return (
    navState.routeEndpoints.find((item) => item.id === navState.routeGoalId)
      ?.label ?? "目的地"
  );
}

/** 経路を探索して結果を反映する */
export function runRouteSearch(
  startId: string,
  goalId: string,
  options: { readonly isAutoReroute?: boolean } = {},
): void {
  if (startId && goalId && startId === goalId) {
    navState.routePlan = null;
    navState.routeProgress = null;
    navState.noticeMessage = "出発地と目的地には別の地点を選択してください。";
    return;
  }

  const transform = $state.snapshot(
    navState.coordinateTransform,
  ) as WorldCoordinateTransform;
  const currentPos = navState.currentPosition;
  const transitLayers =
    navState.travelMode === "transit"
      ? selectTransitLayers(navState.layers)
      : undefined;

  const plan = findNavigatorRoute(
    roadGraph,
    EMPTY_ENDPOINT_CATALOG,
    startId,
    goalId,
    {
      mode: navState.travelMode,
      ...(currentPos?.yawDeg !== undefined
        ? { startYawDeg: currentPos.yawDeg }
        : {}),
      currentPosition: currentPos
        ? { x: currentPos.x, y: currentPos.y, z: currentPos.z }
        : null,
      ...(transitLayers ? { transitLayers } : {}),
      coordinateTransform: transform,
    },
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
  navState.rerouteNotice = options.isAutoReroute
    ? "ルートから外れたため再検索しました。"
    : "";
  if (!options.isAutoReroute) {
    rerouteMonitor.reset();
    const routeBounds = computeRouteGeoBounds(plan, transform);
    if (routeBounds) {
      navState.followPosition = false;
      fitCameraToBounds(routeBounds, -0.3);
    }
  }
  updateRouteProgressFromCurrentPosition(false);
}

/** 経路をクリアする */
export function clearActiveRoute(): void {
  navState.routePlan = null;
  navState.routeProgress = null;
  navState.routeGoalId = "";
  navState.rerouteNotice = "";
  rerouteMonitor.reset();
}

/** 案内ステップ位置へ地図中心を移動する */
export function focusRouteStep(step: RouteGuidanceStep): void {
  navState.followPosition = false;
  const transform = $state.snapshot(
    navState.coordinateTransform,
  ) as WorldCoordinateTransform;
  const geo = worldToGeo(step.point, transform);
  navState.mapCenter = { lon: geo.lon, lat: geo.lat };
  navState.mapZoom = Math.max(navState.mapZoom, 16);
}

/** 現在地スナップショットを更新し、既定出発地の自動割当・進行評価・自動再探索を実行する */
export function applyCurrentPositionSnapshot(
  snapshot: PositionSnapshot | null,
): void {
  navState.currentPosition = snapshot;
  if (snapshot && !navState.routeStartPinnedByUser) {
    navState.routeStartId = CURRENT_POSITION_ENDPOINT_ID;
  }
  updateRouteProgressFromCurrentPosition(true);
}

/** VR オーバーレイからのボタン操作を実行する */
export function handleVrOverlayAction(action: NavigatorVrActionId): void {
  switch (action) {
    case "toggle_heading_mode":
      toggleOrientationMode();
      return;
    case "cycle_travel_mode":
      cycleTravelMode();
      return;
    case "reroute_or_clear":
      if (
        navState.routeProgress?.isOffRoute ||
        (!navState.routePlan && navState.routeStartId && navState.routeGoalId)
      ) {
        const startId = navState.currentPosition
          ? CURRENT_POSITION_ENDPOINT_ID
          : navState.routeStartId;
        runRouteSearch(startId, navState.routeGoalId);
      } else if (navState.routePlan) {
        clearActiveRoute();
      }
      return;
  }
}

function resolveSearchReferencePoint(): GeoPosition | undefined {
  if (navState.currentPosition) {
    const transform = $state.snapshot(
      navState.coordinateTransform,
    ) as WorldCoordinateTransform;
    const pos = navState.currentPosition;
    const geo = worldToGeo({ x: pos.x, y: pos.y, z: pos.z }, transform);
    if (Number.isFinite(geo.lon) && Number.isFinite(geo.lat)) {
      return [geo.lon, geo.lat];
    }
  }
  return [navState.mapCenter.lon, navState.mapCenter.lat];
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

function updateRouteProgressFromCurrentPosition(
  allowAutoReroute: boolean,
): void {
  if (!navState.routePlan || !navState.currentPosition) {
    navState.routeProgress = null;
    rerouteMonitor.reset();
    return;
  }
  const plan = $state.snapshot(navState.routePlan) as RoutePlan;
  const pos = navState.currentPosition;
  const progress = evaluateRouteProgress(
    { x: pos.x, y: pos.y, z: pos.z },
    plan,
  );
  navState.routeProgress = progress;

  if (
    allowAutoReroute &&
    rerouteMonitor.evaluate(
      progress,
      pos.timestampMs,
      Boolean(navState.routeGoalId),
    )
  ) {
    const rerouteStart = CURRENT_POSITION_ENDPOINT_ID;
    if (rerouteStart !== navState.routeGoalId) {
      runRouteSearch(rerouteStart, navState.routeGoalId, {
        isAutoReroute: true,
      });
    }
  }
}
