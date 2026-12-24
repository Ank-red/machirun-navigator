/** クラウド地図・検索駆動表示・境界/視点保持・マルチモーダル経路案内・テーマ・設定ダイアログ状態の一元管理 */

import { fetchCloudMapBundle } from "@ankred/toolkit-machirun/cloud";
import { worldToGeo } from "@ankred/toolkit-machirun/geo";
import { basemapToBackgroundConfig } from "@ankred/toolkit-machirun/layers";
import type {
  GeoBounds,
  GeoPoint,
  GeoPosition,
  MapBackgroundConfig,
  MapBasemapEntry,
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
  WorldBounds3D,
  WorldCoordinateTransform,
} from "@ankred/toolkit-machirun";
import { CLOUD_MAP_CATALOG_URL } from "../core/cloudConfig.ts";
import {
  applyCategoryChipLayerVisibility,
  resolveQuantizedSearchReference,
  runNavigatorPlaceSearch,
  selectHighlightedSearchResults,
} from "../core/mapSearch.ts";
import type { SearchCategoryChipId } from "../core/mapSearch.ts";
import {
  createFallbackCoordinateTransform,
  DEFAULT_GEO_BOUNDS,
} from "../core/mapSources.ts";
import {
  clampCenterToBounds,
  computeOrientationToggle,
} from "../core/mapViewport.ts";
import { AutoRerouteMonitor } from "../core/navigationMonitor.ts";
import { IS_TAURI } from "../core/platform.ts";
import { CURRENT_POSITION_ENDPOINT_ID } from "../core/routingAdapter.ts";
import { sanitizeWorkspaceTab } from "../core/settingsCategories.ts";
import type {
  SettingsCategoryId,
  WorkspaceTabId,
} from "../core/settingsCategories.ts";
import { nextTravelMode } from "../core/vrOverlay.ts";
import {
  computeFitAllTargetBounds,
  computeFittedCamera,
  prepareLoadedCloudMapBundle,
} from "./navigatorMapOps.ts";
import {
  computeRouteSearchOutcome,
  evaluateNavigatorProgress,
  resolveAssignedRouteState,
} from "./navigatorRouting.ts";
import {
  cycleNavigatorThemeController,
  DEFAULT_THEME_COLOR,
  getCurrentThemeState,
  initNavigatorThemeController,
  resolveNavigatorThemeIcon,
  resolveNavigatorThemeLabel,
  setNavigatorThemeModeController,
} from "./navigatorTheme.ts";
import type { NavigatorThemeMode } from "./navigatorTheme.ts";

export { DEFAULT_THEME_COLOR };

const initialTransform = createFallbackCoordinateTransform(DEFAULT_GEO_BOUNDS);
const rerouteMonitor = new AutoRerouteMonitor();
const transformListeners = new Set<
  (transform: WorldCoordinateTransform) => void
>();
const validBoundsListeners = new Set<(bounds: WorldBounds3D | null) => void>();

let roadGraph: RoadGraph = { schemaVersion: 1, nodes: [], edges: [] };
let activeWorldBounds: GeoBounds | null = null;
let activeValidBounds3D: WorldBounds3D | null = null;
let hasInitializedViewport = false;
let initialFitBoundsPending: GeoBounds | null = null;

/** ナビゲーターの UI・設定リアクティブ状態（大型イミュータブルデータは `$state.raw` 分離） */
const navUiState = $state({
  loading: false,
  errorMessage: "",
  noticeMessage: "",
  rerouteNotice: "",
  activeTab: "explore" as WorkspaceTabId,
  drawerOpen: false,
  settingsOpen: false,
  settingsCategoryId: "map" as SettingsCategoryId,
  worldName: "",
  manifestGeneratedAt: "",
  dataVersion: "",
  placeSearchQuery: "",
  activeCategoryChipId: null as SearchCategoryChipId | null,
  background: { kind: "none" } as MapBackgroundConfig,
  activeBasemapId: "",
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
  themeMode: getCurrentThemeState().mode,
  themeResolved: getCurrentThemeState().resolved,
});

// 大型イミュータブル配列・オブジェクトを深い Proxy 化から外し、参照差し替えで通知する
let layersRaw = $state.raw<MapLayerSource[]>([]);
let basemapsRaw = $state.raw<MapBasemapEntry[]>([]);
let maxBoundsRaw = $state.raw<GeoBounds>(DEFAULT_GEO_BOUNDS);
let coordinateTransformRaw =
  $state.raw<WorldCoordinateTransform>(initialTransform);
let routeEndpointsRaw = $state.raw<ReadonlyArray<RouteEndpointOption>>([]);
let routePlanRaw = $state.raw<RoutePlan | null>(null);
let routeProgressRaw = $state.raw<RouteProgress | null>(null);
let currentPositionRaw = $state.raw<PositionSnapshot | null>(null);
let selectedHitRaw = $state.raw<MapFeatureHit | null>(null);
let searchRefPointRaw = $state.raw<GeoPosition | undefined>(undefined);
let lastSearchRefKey = "";

/** ナビゲーター全体のリアクティブ状態ファサード */
export const navState = {
  get loading() {
    return navUiState.loading;
  },
  set loading(v: boolean) {
    navUiState.loading = v;
  },
  get errorMessage() {
    return navUiState.errorMessage;
  },
  set errorMessage(v: string) {
    navUiState.errorMessage = v;
  },
  get noticeMessage() {
    return navUiState.noticeMessage;
  },
  set noticeMessage(v: string) {
    navUiState.noticeMessage = v;
  },
  get rerouteNotice() {
    return navUiState.rerouteNotice;
  },
  set rerouteNotice(v: string) {
    navUiState.rerouteNotice = v;
  },
  get activeTab() {
    return navUiState.activeTab;
  },
  set activeTab(v: WorkspaceTabId) {
    navUiState.activeTab = sanitizeWorkspaceTab(v, IS_TAURI);
  },
  get drawerOpen() {
    return navUiState.drawerOpen;
  },
  set drawerOpen(v: boolean) {
    navUiState.drawerOpen = v;
  },
  get settingsOpen() {
    return navUiState.settingsOpen;
  },
  set settingsOpen(v: boolean) {
    navUiState.settingsOpen = v;
  },
  get settingsCategoryId() {
    return navUiState.settingsCategoryId;
  },
  set settingsCategoryId(v: SettingsCategoryId) {
    navUiState.settingsCategoryId = v;
  },
  get worldName() {
    return navUiState.worldName;
  },
  set worldName(v: string) {
    navUiState.worldName = v;
  },
  get manifestGeneratedAt() {
    return navUiState.manifestGeneratedAt;
  },
  set manifestGeneratedAt(v: string) {
    navUiState.manifestGeneratedAt = v;
  },
  get dataVersion() {
    return navUiState.dataVersion;
  },
  set dataVersion(v: string) {
    navUiState.dataVersion = v;
  },
  get layers() {
    return layersRaw;
  },
  set layers(v: MapLayerSource[]) {
    layersRaw = v;
  },
  get basemaps() {
    return basemapsRaw;
  },
  set basemaps(v: MapBasemapEntry[]) {
    basemapsRaw = v;
  },
  get activeBasemapId() {
    return navUiState.activeBasemapId;
  },
  set activeBasemapId(v: string) {
    navUiState.activeBasemapId = v;
  },
  get maxBounds() {
    return maxBoundsRaw;
  },
  set maxBounds(v: GeoBounds) {
    maxBoundsRaw = v;
  },
  get placeSearchQuery() {
    return navUiState.placeSearchQuery;
  },
  set placeSearchQuery(v: string) {
    navUiState.placeSearchQuery = v;
  },
  get activeCategoryChipId() {
    return navUiState.activeCategoryChipId;
  },
  set activeCategoryChipId(v: SearchCategoryChipId | null) {
    navUiState.activeCategoryChipId = v;
  },
  get selectedHit() {
    return selectedHitRaw;
  },
  set selectedHit(v: MapFeatureHit | null) {
    selectedHitRaw = v;
  },
  get background() {
    return navUiState.background;
  },
  set background(v: MapBackgroundConfig) {
    navUiState.background = v;
  },
  get coordinateTransform() {
    return coordinateTransformRaw;
  },
  set coordinateTransform(v: WorldCoordinateTransform) {
    coordinateTransformRaw = v;
  },
  get mapCenter() {
    return navUiState.mapCenter;
  },
  set mapCenter(v: GeoPoint) {
    navUiState.mapCenter = v;
  },
  get mapZoom() {
    return navUiState.mapZoom;
  },
  set mapZoom(v: number) {
    navUiState.mapZoom = v;
  },
  get mapBearingDeg() {
    return navUiState.mapBearingDeg;
  },
  set mapBearingDeg(v: number) {
    navUiState.mapBearingDeg = v;
  },
  get orientationMode() {
    return navUiState.orientationMode;
  },
  set orientationMode(v: MapOrientationMode) {
    navUiState.orientationMode = v;
  },
  get followPosition() {
    return navUiState.followPosition;
  },
  set followPosition(v: boolean) {
    navUiState.followPosition = v;
  },
  get travelMode() {
    return navUiState.travelMode;
  },
  set travelMode(v: TravelMode) {
    navUiState.travelMode = v;
  },
  get routeStartId() {
    return navUiState.routeStartId;
  },
  set routeStartId(v: string) {
    navUiState.routeStartId = v;
  },
  get routeGoalId() {
    return navUiState.routeGoalId;
  },
  set routeGoalId(v: string) {
    navUiState.routeGoalId = v;
  },
  get routeStartPinnedByUser() {
    return navUiState.routeStartPinnedByUser;
  },
  set routeStartPinnedByUser(v: boolean) {
    navUiState.routeStartPinnedByUser = v;
  },
  get routeEndpoints() {
    return routeEndpointsRaw;
  },
  set routeEndpoints(v: ReadonlyArray<RouteEndpointOption>) {
    routeEndpointsRaw = v;
  },
  get routePlan() {
    return routePlanRaw;
  },
  set routePlan(v: RoutePlan | null) {
    routePlanRaw = v;
  },
  get routeProgress() {
    return routeProgressRaw;
  },
  set routeProgress(v: RouteProgress | null) {
    routeProgressRaw = v;
  },
  get currentPosition() {
    return currentPositionRaw;
  },
  set currentPosition(v: PositionSnapshot | null) {
    currentPositionRaw = v;
  },
  get themeMode() {
    return navUiState.themeMode;
  },
  set themeMode(v: NavigatorThemeMode) {
    navUiState.themeMode = v;
  },
  get themeResolved() {
    return navUiState.themeResolved;
  },
  set themeResolved(v: typeof navUiState.themeResolved) {
    navUiState.themeResolved = v;
  },
};

/**
 * 座標変換パラメータ更新時の購読コールバックを登録する
 *
 * 登録直後に現在値で 1 回呼び出し、解除関数を返す。
 */
export function onCoordinateTransformChange(
  listener: (transform: WorldCoordinateTransform) => void,
): () => void {
  transformListeners.add(listener);
  listener(coordinateTransformRaw);
  return () => {
    transformListeners.delete(listener);
  };
}

/**
 * テレメトリ記録許可 3D ワールド境界更新時の購読コールバックを登録する
 */
export function onValidWorldBoundsChange(
  listener: (bounds: WorldBounds3D | null) => void,
): () => void {
  validBoundsListeners.add(listener);
  listener(activeValidBounds3D);
  return () => {
    validBoundsListeners.delete(listener);
  };
}

/** テーマを初期化し、システム配色変更に追従する */
export function initializeNavigatorTheme(): void {
  initNavigatorThemeController((mode, resolved) => {
    navState.themeMode = mode;
    navState.themeResolved = resolved;
  });
}

/** テーマモードを循環切替する */
export function cycleNavigatorTheme(): void {
  cycleNavigatorThemeController((mode, resolved) => {
    navState.themeMode = mode;
    navState.themeResolved = resolved;
  });
}

/** テーマモードを明示指定して切り替える */
export function setNavigatorThemeMode(mode: NavigatorThemeMode): void {
  setNavigatorThemeModeController(mode, (nextMode, nextResolved) => {
    navState.themeMode = nextMode;
    navState.themeResolved = nextResolved;
  });
}

/** 現在のテーマアイコン名 */
export function getNavigatorThemeIcon(): string {
  return resolveNavigatorThemeIcon(navState.themeMode);
}

/** 現在のテーマ表示ラベル */
export function getNavigatorThemeLabel(): string {
  return resolveNavigatorThemeLabel(navState.themeMode);
}

/** ナビゲーションタブを選択する（同じタブ再押下で補助パネルを折りたたむ） */
export function selectWorkspaceTab(tabId: WorkspaceTabId): void {
  const safeTab = sanitizeWorkspaceTab(tabId, IS_TAURI);
  if (safeTab === "explore") {
    navState.activeTab = "explore";
    navState.drawerOpen = false;
    return;
  }
  if (navState.activeTab === safeTab && navState.drawerOpen) {
    navState.drawerOpen = false;
    return;
  }
  navState.activeTab = safeTab;
  navState.drawerOpen = true;
}

/** 共通設定ダイアログを開く */
export function openSettingsDialog(
  categoryId: SettingsCategoryId = "map",
): void {
  const safeCategory: SettingsCategoryId =
    !IS_TAURI && (categoryId === "vr" || categoryId === "integration")
      ? "map"
      : categoryId;
  navState.settingsCategoryId = safeCategory;
  navState.settingsOpen = true;
}

/** 共通設定ダイアログを閉じる */
export function closeSettingsDialog(): void {
  navState.settingsOpen = false;
}

/** アクティブな背景レイヤーを切り替えて `background` 設定と同期する */
export function setActiveBasemapId(basemapId: string): void {
  const target = basemapsRaw.find((entry) => entry.id === basemapId);
  navState.activeBasemapId = target ? target.id : "";
  navState.background = target
    ? basemapToBackgroundConfig(target)
    : { kind: "none" };
}

/** 初回読込時に保留された `fitToBounds` 境界を 1 回だけ消費して返す */
export function consumeInitialFitBounds(): GeoBounds | null {
  const bounds = initialFitBoundsPending;
  initialFitBoundsPending = null;
  return bounds;
}

/**
 * クラウドカタログから全レイヤー・道路グラフ・境界・背景定義を読み込む
 *
 * 初回起動時のみカメラを初期フィットし、2 回目以降および `preserveViewport: true`
 * 時は現在の `center`・`zoom`・`bearingDeg`・`orientationMode`・`followPosition` を保持する。
 */
export async function loadCloudMap(
  options: {
    readonly bustCache?: boolean;
    readonly preserveViewport?: boolean;
  } = {},
): Promise<void> {
  if (navState.loading) return;
  navState.loading = true;
  navState.errorMessage = "";
  navState.noticeMessage = "";
  navState.rerouteNotice = "";

  const isReload = hasInitializedViewport || options.preserveViewport === true;

  try {
    const bundle = await fetchCloudMapBundle({
      catalogUrl: CLOUD_MAP_CATALOG_URL,
      ...(options.bustCache ? { bustCache: true } : {}),
    });
    roadGraph = bundle.roadGraph;

    const prepared = prepareLoadedCloudMapBundle({
      bundle,
      prevLayers: layersRaw,
      activeCategoryChipId: navState.activeCategoryChipId,
      prevBasemapId: navUiState.activeBasemapId,
      isReload,
      hasInitializedViewport,
      preserveViewport: options.preserveViewport,
      currentCenter: navUiState.mapCenter,
      currentZoom: navUiState.mapZoom,
      currentBearingDeg: navUiState.mapBearingDeg,
    });
    navState.layers = prepared.layers;
    basemapsRaw = prepared.basemaps;
    setActiveBasemapId(prepared.activeBasemapId);
    navState.coordinateTransform = prepared.coordinateTransform;
    for (const listener of transformListeners) {
      listener(prepared.coordinateTransform);
    }
    activeWorldBounds = prepared.activeWorldBounds;
    maxBoundsRaw = prepared.maxBounds;
    activeValidBounds3D = prepared.validBounds3D;
    for (const listener of validBoundsListeners) {
      listener(activeValidBounds3D);
    }
    hasInitializedViewport = prepared.hasInitializedViewport;
    navState.mapCenter = prepared.mapCenter;
    navState.mapZoom = prepared.mapZoom;
    navState.mapBearingDeg = prepared.mapBearingDeg;
    if (prepared.initialFitBoundsPending) {
      initialFitBoundsPending = prepared.initialFitBoundsPending;
    }

    navState.routeEndpoints = [...bundle.routeEndpoints];
    navState.worldName = bundle.world?.name ?? "";
    navState.dataVersion = bundle.manifest.dataVersion ?? "";
    navState.manifestGeneratedAt = bundle.manifest.generatedAt;

    if (!isReload) {
      navState.selectedHit = null;
      navState.routeStartId =
        navState.currentPosition && !navState.routeStartPinnedByUser
          ? CURRENT_POSITION_ENDPOINT_ID
          : "";
      navState.routeGoalId = "";
      navState.routePlan = null;
      navState.routeProgress = null;
      rerouteMonitor.reset();
    } else if (options.bustCache) {
      navState.noticeMessage = "最新の地図データに更新しました。";
    }
    syncSearchReferencePoint();
  } catch {
    navState.errorMessage =
      "地図データを読み込めませんでした。通信状態を確認のうえ、再試行してください。";
  } finally {
    navState.loading = false;
  }
}

/** レイヤーの表示状態を切り替える（`$state.raw` 向けに新配列へ置換） */
export function setLayerVisible(layerId: string, visible: boolean): void {
  const idx = layersRaw.findIndex((layer) => layer.entry.id === layerId);
  const target = idx >= 0 ? layersRaw[idx] : undefined;
  if (!target || target.visible === visible) return;
  layersRaw = layersRaw.map((layer, i) =>
    i === idx ? { ...layer, visible } : layer,
  );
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

/** 検索距離ソート用の参照座標を 25m グリッドへ量子化して差分更新する */
export function syncSearchReferencePoint(): void {
  const resolved = resolveQuantizedSearchReference(
    currentPositionRaw,
    navUiState.mapCenter,
    coordinateTransformRaw,
  );
  if (resolved.key === lastSearchRefKey) return;
  lastSearchRefKey = resolved.key;
  searchRefPointRaw = resolved.point;
}

/** 現在の検索クエリ・アクティブチップに対する全レイヤー横断検索結果を返す */
export function computePlaceSearchResults(): MapSearchResult[] {
  return runNavigatorPlaceSearch(
    layersRaw,
    navUiState.placeSearchQuery,
    navUiState.activeCategoryChipId,
    searchRefPointRaw,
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
  navState.mapCenter = clampCenterToBounds(
    { lon: result.center[0], lat: result.center[1] },
    maxBoundsRaw,
  );
  navState.mapZoom = Math.max(navState.mapZoom, 16.5);
}

/** 表示中の全レイヤー（または `worldBounds`）が収まるようビューポートをフィットする */
export function fitAllVisibleLayers(): void {
  navState.followPosition = false;
  fitCameraToBounds(
    computeFitAllTargetBounds(navState.layers, activeWorldBounds, maxBoundsRaw),
  );
}

/**
 * 地図回転追従モード（北が上 / 進行方向が上）を切り替える
 *
 * `followPosition` は独立して保持し、`MapCanvas` のコンパスボタンと状態・挙動を一致させる。
 */
export function toggleOrientationMode(): void {
  const next = computeOrientationToggle(
    navState.orientationMode,
    navState.mapBearingDeg,
    currentPositionRaw,
  );
  navState.orientationMode = next.orientationMode;
  navState.mapBearingDeg = next.bearingDeg;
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
 * 選択中地物の道路エッジ投影アンカーを出発地または目的地へ設定する
 */
export function assignRouteEndpointFromHit(
  hit: MapFeatureHit,
  role: "start" | "goal",
): void {
  const res = resolveAssignedRouteState({
    hit,
    role,
    roadGraph,
    transform: coordinateTransformRaw,
    endpoints: navState.routeEndpoints,
    currentStartId: navState.routeStartId,
    currentGoalId: navState.routeGoalId,
    startPinnedByUser: navState.routeStartPinnedByUser,
    hasCurrentPosition: navState.currentPosition !== null,
  });
  navState.noticeMessage = res.noticeMessage;
  if (!res.ok) return;
  navState.routeEndpoints = [...res.nextEndpoints];
  navState.routeStartId = res.nextStartId;
  navState.routeGoalId = res.nextGoalId;
  navState.routeStartPinnedByUser = res.nextStartPinned;
  if (navState.routeStartId && navState.routeGoalId) {
    runRouteSearch(navState.routeStartId, navState.routeGoalId);
  }
}

/** 読み込み済みの道路グラフ参照を返す */
export function getNavigatorRoadGraph(): RoadGraph {
  return roadGraph;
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
  const isAutoReroute = options.isAutoReroute === true;
  const outcome = computeRouteSearchOutcome({
    roadGraph,
    routeEndpoints: navState.routeEndpoints,
    layers: layersRaw,
    travelMode: navState.travelMode,
    transform: coordinateTransformRaw,
    currentPosition: currentPositionRaw,
    currentInTunnelHint: routeProgressRaw?.isTunnel,
    startId,
    goalId,
    isAutoReroute,
  });
  if (!outcome.ok) {
    navState.routePlan = null;
    navState.routeProgress = null;
    navState.noticeMessage = outcome.noticeMessage;
    return;
  }
  navState.routePlan = outcome.plan;
  navState.noticeMessage = "";
  navState.rerouteNotice = outcome.rerouteNotice;
  if (!isAutoReroute) {
    rerouteMonitor.reset();
    if (outcome.fitBounds) {
      navState.followPosition = false;
      fitCameraToBounds(outcome.fitBounds, -0.3);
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
  const geo = worldToGeo(step.point, coordinateTransformRaw);
  navState.mapCenter = clampCenterToBounds(
    { lon: geo.lon, lat: geo.lat },
    maxBoundsRaw,
  );
  navState.mapZoom = Math.max(navState.mapZoom, 16);
}

/** 現在地スナップショットを更新し、既定出発地の自動割当・進行評価・自動再探索を実行する */
export function applyCurrentPositionSnapshot(
  snapshot: PositionSnapshot | null,
): void {
  currentPositionRaw = snapshot;
  if (snapshot && !navState.routeStartPinnedByUser) {
    navState.routeStartId = CURRENT_POSITION_ENDPOINT_ID;
  }
  syncSearchReferencePoint();
  updateRouteProgressFromCurrentPosition(true);
}

function fitCameraToBounds(bounds: GeoBounds, zoomOffset: number = 0): void {
  const fitted = computeFittedCamera(bounds, maxBoundsRaw, zoomOffset);
  navState.mapCenter = fitted.center;
  navState.mapZoom = fitted.zoom;
}

function updateRouteProgressFromCurrentPosition(
  allowAutoReroute: boolean,
): void {
  const { progress, shouldReroute } = evaluateNavigatorProgress({
    plan: routePlanRaw,
    position: currentPositionRaw,
    previousProgress: routeProgressRaw,
    rerouteMonitor,
    routeGoalId: navState.routeGoalId,
    allowAutoReroute,
  });
  routeProgressRaw = progress;
  if (shouldReroute) {
    runRouteSearch(CURRENT_POSITION_ENDPOINT_ID, navState.routeGoalId, {
      isAutoReroute: true,
    });
  }
}
