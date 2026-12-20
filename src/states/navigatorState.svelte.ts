/** 地図データソース・レイヤー・背景・オルソ位置調整・経路探索・テーマ状態の一元管理 */

import {
  computeGeoBoundsFromFeatures,
  geoToWorld,
} from "@ankred/toolkit-machirun/geo";
import {
  normalizeMapManifest,
  parseSafeGeoJson,
  validateMapAssetUrl,
} from "@ankred/toolkit-machirun/layers";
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
  MapManifestV2,
  PositionSnapshot,
  RoadGraph,
  RouteGuidanceStep,
  RoutePlan,
  RouteProgress,
  WorldBounds2D,
  WorldCoordinateTransform,
} from "@ankred/toolkit-machirun";
import {
  classifyLayerFileName,
  createLegacyLayerMetaResolver,
  enrichFeatureCollectionProperties,
  formatLayerLabel,
  pickLayerColor,
} from "../core/layerCatalog.ts";
import {
  pickLocalMapFolder,
  readLocalMapImage,
  readLocalMapManifest,
  readLocalMapText,
} from "../core/localMapBridge.ts";
import {
  adaptLegacyManifestInput,
  buildInitialMapSources,
  createFallbackCoordinateTransform,
  DEFAULT_GEO_BOUNDS,
  DEFAULT_LOCAL_MANIFEST_URL,
  deriveBaseUrlFromManifestUrl,
  estimateZoomForBounds,
  extractRelativeAssetPath,
  geoBoundsToWorldBounds,
  getPrimaryManifestTilePreset,
  validateManifestUrl,
  worldBoundsToGeoBounds,
} from "../core/mapSources.ts";
import { IS_TAURI } from "../core/platform.ts";
import {
  buildNavigatorRoadGraph,
  extractRouteEndpointCatalog,
  findNavigatorRoute,
} from "../core/routingAdapter.ts";
import type { MapSourceProfile, RouteEndpointCatalog } from "../core/types.ts";

const themeController = new ThemeController({
  storageKey: "machirun_navigator_theme_mode",
  defaultMode: "system",
  allowSystem: true,
});

const initialSources = buildInitialMapSources(
  import.meta.env.VITE_MAP_MANIFEST_URL,
  IS_TAURI,
);

const initialTransform = createFallbackCoordinateTransform(DEFAULT_GEO_BOUNDS);

let roadGraph: RoadGraph = { schemaVersion: 1, nodes: [], edges: [] };
let endpointCatalog: RouteEndpointCatalog = {
  options: [],
  coordinates: new Map(),
};

/** ナビゲーター全体のリアクティブ状態 */
export const navState = $state({
  loading: false,
  errorMessage: "",
  noticeMessage: "",
  activeTab: "map" as "map" | "info",
  sources: initialSources as MapSourceProfile[],
  activeSourceId: "local",
  customRemoteManifestUrl: import.meta.env.VITE_MAP_MANIFEST_URL ?? "",
  localFolderPath: "",
  manifestGeneratedAt: "",
  dataVersion: "",
  layers: [] as MapLayerSource[],
  layerSearchQuery: "",
  selectedHit: null as MapFeatureHit | null,
  background: { kind: "none" } as MapBackgroundConfig,
  orthoBaseGeoBounds: { ...DEFAULT_GEO_BOUNDS } as GeoBounds,
  coordinateTransform: initialTransform as WorldCoordinateTransform,
  mapCenter: {
    lon: (DEFAULT_GEO_BOUNDS.minLon + DEFAULT_GEO_BOUNDS.maxLon) * 0.5,
    lat: (DEFAULT_GEO_BOUNDS.minLat + DEFAULT_GEO_BOUNDS.maxLat) * 0.5,
  } as GeoPoint,
  mapZoom: 14,
  routeStartId: "",
  routeGoalId: "",
  routeEndpoints: [] as ReadonlyArray<{
    readonly id: string;
    readonly label: string;
    readonly category?: MapLayerSource["entry"]["category"];
  }>,
  routePlan: null as RoutePlan | null,
  routeProgress: null as RouteProgress | null,
  roadEdgeCount: 0,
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

/** データソース選択肢（UI 向け） */
export function getDataSourceOptions() {
  return navState.sources.map((src) => ({
    id: src.kind,
    label: src.label,
    description: src.manifestUrl || src.folderPath || undefined,
  }));
}

function rebuildRoutingStructures(): void {
  const layers = $state.snapshot(navState.layers) as MapLayerSource[];
  const transform = $state.snapshot(
    navState.coordinateTransform,
  ) as WorldCoordinateTransform;
  roadGraph = buildNavigatorRoadGraph(layers, transform);
  endpointCatalog = extractRouteEndpointCatalog(layers, transform);
  navState.routeEndpoints = endpointCatalog.options;
  navState.roadEdgeCount = roadGraph.edges.length;
  navState.routePlan = null;
  navState.routeProgress = null;
}

function fitCameraToBounds(bounds: GeoBounds): void {
  navState.mapCenter = {
    lon: (bounds.minLon + bounds.maxLon) * 0.5,
    lat: (bounds.minLat + bounds.maxLat) * 0.5,
  };
  navState.mapZoom = estimateZoomForBounds(bounds);
}

function applyLoadedDataset(
  manifest: MapManifestV2,
  loadedLayers: MapLayerSource[],
  rawLegacyTiles: unknown,
): void {
  const computedBounds =
    manifest.bounds ??
    computeGeoBoundsFromFeatures(loadedLayers.map((l) => l.collection)) ??
    DEFAULT_GEO_BOUNDS;
  const transform =
    manifest.coordinateTransform ??
    createFallbackCoordinateTransform(computedBounds);

  navState.layers = loadedLayers;
  navState.selectedHit = null;
  navState.manifestGeneratedAt = manifest.generatedAt;
  navState.dataVersion = manifest.dataVersion ?? "";
  navState.coordinateTransform = transform;
  navState.orthoBaseGeoBounds = { ...computedBounds };

  const primaryTile = getPrimaryManifestTilePreset(manifest);
  if (primaryTile) {
    navState.background = {
      kind: "xyz",
      tileUrlTemplate: primaryTile.tileUrlTemplate,
      minZoom: primaryTile.minZoom,
      maxZoom: primaryTile.maxZoom,
      ...(primaryTile.bounds ? { bounds: primaryTile.bounds } : {}),
      opacity: 0.85,
      ...(primaryTile.tileSize ? { tileSize: primaryTile.tileSize } : {}),
    };
  } else {
    applyLegacyTilesObject(rawLegacyTiles);
  }

  fitCameraToBounds(computedBounds);
  rebuildRoutingStructures();
}

function applyLegacyTilesObject(rawTiles: unknown): void {
  if (!rawTiles || typeof rawTiles !== "object" || Array.isArray(rawTiles)) {
    return;
  }
  const obj = rawTiles as Record<string, unknown>;
  if (obj.kind === "xyz" && typeof obj.urlTemplate === "string") {
    const safeCheck = validateMapAssetUrl(
      obj.urlTemplate
        .replaceAll("{z}", "0")
        .replaceAll("{x}", "0")
        .replaceAll("{y}", "0"),
    );
    if (!safeCheck) return;
    navState.background = {
      kind: "xyz",
      tileUrlTemplate: obj.urlTemplate,
      minZoom: typeof obj.minZoom === "number" ? obj.minZoom : 0,
      maxZoom: typeof obj.maxZoom === "number" ? obj.maxZoom : 18,
      opacity: typeof obj.opacity === "number" ? obj.opacity : 0.85,
    };
  } else if (
    obj.kind === "image" &&
    typeof obj.url === "string" &&
    obj.bounds &&
    typeof obj.bounds === "object"
  ) {
    const safeUrl = validateMapAssetUrl(obj.url);
    const b = obj.bounds as Record<string, unknown>;
    if (
      safeUrl &&
      typeof b.minLon === "number" &&
      typeof b.maxLon === "number" &&
      typeof b.minLat === "number" &&
      typeof b.maxLat === "number"
    ) {
      navState.background = {
        kind: "image",
        imageUrl: safeUrl,
        bounds: {
          minLon: b.minLon,
          maxLon: b.maxLon,
          minLat: b.minLat,
          maxLat: b.maxLat,
        },
        opacity: typeof obj.opacity === "number" ? obj.opacity : 0.75,
      };
    }
  }
}

/** HTTP / ローカル静的配信の `manifest.json` からレイヤー群を読み込む */
export async function loadManifestFromUrl(
  manifestUrl: string = DEFAULT_LOCAL_MANIFEST_URL,
  sourceKind: "local" | "remote" = "local",
): Promise<void> {
  const safeUrl = validateManifestUrl(manifestUrl);
  if (!safeUrl) {
    navState.errorMessage =
      "マニフェスト URL は HTTPS または同一オリジン相対パスのみ指定できます。";
    return;
  }

  navState.loading = true;
  navState.errorMessage = "";
  navState.activeSourceId = sourceKind;

  try {
    const res = await fetch(safeUrl, { cache: "no-store" });
    if (!res.ok) {
      navState.layers = [];
      navState.manifestGeneratedAt = "";
      navState.errorMessage =
        sourceKind === "local"
          ? "ローカルマップの manifest.json が見つかりません。bun run sync:local-map を実行するか、GeoJSON を追加してください。"
          : `リモートマニフェストの取得に失敗しました (HTTP ${res.status})。`;
      return;
    }

    const rawJson = (await res.json()) as unknown;
    const baseUrl = deriveBaseUrlFromManifestUrl(safeUrl);
    const layersBaseUrl = `${baseUrl}layers/`;
    const adapted = adaptLegacyManifestInput(rawJson, layersBaseUrl);
    const manifest = normalizeMapManifest(adapted, {
      legacyBaseUrl: layersBaseUrl,
      resolveLegacyLayerMeta: createLegacyLayerMetaResolver(layersBaseUrl),
    });

    const loadedLayers: MapLayerSource[] = [];
    for (const entry of manifest.layers) {
      const layerRes = await fetch(entry.url, { cache: "no-store" });
      if (!layerRes.ok) continue;
      const layerText = await layerRes.text();
      try {
        const parsed = parseSafeGeoJson(layerText, {
          enforceLonLatBounds: true,
        });
        const enriched = enrichFeatureCollectionProperties(
          parsed,
          entry.id,
          entry.name,
          entry.category,
        );
        if (enriched.features.length > 0) {
          loadedLayers.push({
            entry: { ...entry, featureCount: enriched.features.length },
            collection: enriched,
            visible: entry.defaultVisible ?? true,
          });
        }
      } catch {
        // 不正な単一レイヤーはスキップし他のレイヤー表示を継続する
      }
    }

    const rawTiles =
      rawJson && typeof rawJson === "object" && !Array.isArray(rawJson)
        ? (rawJson as Record<string, unknown>).tiles
        : null;
    applyLoadedDataset(manifest, loadedLayers, rawTiles);
  } catch (err) {
    navState.errorMessage = `マップデータの読み込みに失敗しました: ${String(err)}`;
  } finally {
    navState.loading = false;
  }
}

/** Tauri 専用: ローカルフォルダ選択ダイアログから安全検証付きで地図を読み込む */
export async function pickAndLoadLocalMapFolder(): Promise<void> {
  if (!IS_TAURI) return;
  const selected = await pickLocalMapFolder();
  if (!selected) return;
  await loadLocalMapFromFolder(selected);
}

/** Tauri 専用: 指定されたローカルフォルダ内の `manifest.json` とレイヤーを検証読込する */
export async function loadLocalMapFromFolder(
  folderPath: string,
): Promise<void> {
  if (!IS_TAURI) return;
  navState.loading = true;
  navState.errorMessage = "";
  navState.activeSourceId = "tauri-folder";
  navState.localFolderPath = folderPath;

  try {
    const manifestResult = await readLocalMapManifest(folderPath);
    const rawJson = JSON.parse(manifestResult.manifestJson) as unknown;
    const adapted = adaptLegacyManifestInput(rawJson, "/layers/");
    const manifest = normalizeMapManifest(adapted, {
      legacyBaseUrl: "/layers/",
      resolveLegacyLayerMeta: createLegacyLayerMetaResolver("/layers/"),
    });

    const loadedLayers: MapLayerSource[] = [];
    for (const entry of manifest.layers) {
      const rel = extractRelativeAssetPath(entry.url);
      if (!rel) continue;
      try {
        const asset = await readLocalMapText(folderPath, rel);
        const parsed = parseSafeGeoJson(asset.content, {
          enforceLonLatBounds: true,
        });
        const enriched = enrichFeatureCollectionProperties(
          parsed,
          entry.id,
          entry.name,
          entry.category,
        );
        if (enriched.features.length > 0) {
          loadedLayers.push({
            entry: { ...entry, featureCount: enriched.features.length },
            collection: enriched,
            visible: entry.defaultVisible ?? true,
          });
        }
      } catch {
        // 不正・欠落レイヤーはスキップする
      }
    }

    let rawTiles =
      rawJson && typeof rawJson === "object" && !Array.isArray(rawJson)
        ? (rawJson as Record<string, unknown>).tiles
        : null;
    if (
      rawTiles &&
      typeof rawTiles === "object" &&
      !Array.isArray(rawTiles) &&
      (rawTiles as Record<string, unknown>).kind === "image"
    ) {
      const rawUrl = String((rawTiles as Record<string, unknown>).url ?? "");
      const relImg = extractRelativeAssetPath(rawUrl);
      if (relImg) {
        try {
          const imgAsset = await readLocalMapImage(folderPath, relImg);
          rawTiles = {
            ...(rawTiles as Record<string, unknown>),
            url: imgAsset.dataUrl,
          };
        } catch {
          rawTiles = null;
        }
      }
    }

    applyLoadedDataset(manifest, loadedLayers, rawTiles);
    navState.noticeMessage = `ローカル地図フォルダを読み込みました（${loadedLayers.length} 件）`;
  } catch (err) {
    navState.errorMessage = `ローカル地図フォルダの読み込みに失敗しました: ${String(err)}`;
  } finally {
    navState.loading = false;
  }
}

/** データソース切替を処理する */
export async function switchDataSource(sourceId: string): Promise<void> {
  if (sourceId === "local") {
    await loadManifestFromUrl(DEFAULT_LOCAL_MANIFEST_URL, "local");
    return;
  }
  if (sourceId === "remote") {
    const url = navState.customRemoteManifestUrl.trim();
    if (!url) {
      navState.activeSourceId = "remote";
      navState.errorMessage =
        "リモート配信マニフェスト URL（HTTPS）を入力して読込を実行してください。";
      return;
    }
    await loadManifestFromUrl(url, "remote");
    return;
  }
  if (sourceId === "tauri-folder" && IS_TAURI) {
    if (navState.localFolderPath) {
      await loadLocalMapFromFolder(navState.localFolderPath);
    } else {
      await pickAndLoadLocalMapFolder();
    }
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

/** 背景設定を変更する（既存 `blob:` URL は不要になったら解放） */
export function updateMapBackground(next: MapBackgroundConfig): void {
  if (
    navState.background.kind === "image" &&
    navState.background.imageUrl.startsWith("blob:") &&
    (next.kind !== "image" || next.imageUrl !== navState.background.imageUrl)
  ) {
    URL.revokeObjectURL(navState.background.imageUrl);
  }
  navState.background = next;
}

/** 背景不透明度を更新する */
export function updateBackgroundOpacity(opacity: number): void {
  const clamped = Math.max(0, Math.min(1, opacity));
  if (navState.background.kind === "image") {
    navState.background = { ...navState.background, opacity: clamped };
  } else if (navState.background.kind === "xyz") {
    navState.background = { ...navState.background, opacity: clamped };
  }
}

/** ブラウザ選択のオルソ背景画像を設定する */
export function setLocalOverlayImageFile(file: File): void {
  const url = URL.createObjectURL(file);
  const currentOpacity =
    navState.background.kind === "image" || navState.background.kind === "xyz"
      ? (navState.background.opacity ?? 0.75)
      : 0.75;
  const bounds =
    navState.background.kind === "image"
      ? navState.background.bounds
      : navState.orthoBaseGeoBounds;
  updateMapBackground({
    kind: "image",
    imageUrl: url,
    bounds: { ...bounds },
    opacity: currentOpacity,
  });
}

/** オルソ画像の地理境界を更新する */
export function updateOrthoGeoBounds(bounds: GeoBounds): void {
  if (navState.background.kind !== "image") return;
  if (bounds.minLon >= bounds.maxLon || bounds.minLat >= bounds.maxLat) return;
  navState.background = {
    ...navState.background,
    bounds: { ...bounds },
  };
}

/** オルソ画像のワールド境界を更新し、`GeoBounds` へ逆変換して反映する */
export function updateOrthoWorldBounds(worldBounds: WorldBounds2D): void {
  if (navState.background.kind !== "image") return;
  if (
    worldBounds.minX >= worldBounds.maxX ||
    worldBounds.minZ >= worldBounds.maxZ
  ) {
    return;
  }
  const transform = $state.snapshot(
    navState.coordinateTransform,
  ) as WorldCoordinateTransform;
  const nextGeo = worldBoundsToGeoBounds(worldBounds, transform);
  updateOrthoGeoBounds(nextGeo);
}

/** 現在のオルソ画像のワールド境界を返す */
export function getCurrentOrthoWorldBounds(): WorldBounds2D {
  const bounds =
    navState.background.kind === "image"
      ? navState.background.bounds
      : navState.orthoBaseGeoBounds;
  const transform = $state.snapshot(
    navState.coordinateTransform,
  ) as WorldCoordinateTransform;
  return geoBoundsToWorldBounds(bounds, transform);
}

/** 追加のローカル GeoJSON ファイルをブラウザから取り込む */
export async function addLocalGeoJsonFiles(files: FileList): Promise<number> {
  let added = 0;
  for (const file of Array.from(files)) {
    const rawText = await file.text();
    try {
      const parsed = parseSafeGeoJson(rawText, { enforceLonLatBounds: true });
      const category = classifyLayerFileName(file.name);
      const label = formatLayerLabel(file.name);
      const id = `upload:${file.name}`;
      const enriched = enrichFeatureCollectionProperties(
        parsed,
        id,
        label,
        category,
      );
      if (enriched.features.length === 0) continue;
      const sameCatCount = navState.layers.filter(
        (l) => l.entry.category === category,
      ).length;
      const nextLayer: MapLayerSource = {
        entry: {
          id,
          name: label,
          category,
          url: `/local-upload/${encodeURIComponent(file.name)}`,
          color: pickLayerColor(category, sameCatCount),
          defaultVisible: true,
          featureCount: enriched.features.length,
        },
        collection: enriched,
        visible: true,
      };
      const existingIdx = navState.layers.findIndex((l) => l.entry.id === id);
      if (existingIdx >= 0) {
        navState.layers[existingIdx] = nextLayer;
      } else {
        navState.layers.push(nextLayer);
      }
      added += 1;
    } catch {
      // 不正な GeoJSON は無視して次のファイルへ進む
    }
  }
  if (added > 0) {
    fitAllVisibleLayers();
    rebuildRoutingStructures();
  }
  return added;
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

/** 選択中地物を出発地または目的地へセットする */
export function assignRouteEndpointFromHit(
  hit: MapFeatureHit,
  role: "start" | "goal",
): void {
  const transform = $state.snapshot(
    navState.coordinateTransform,
  ) as WorldCoordinateTransform;
  const pos =
    hit.feature.geometry.type === "Point"
      ? hit.feature.geometry.coordinates
      : hit.feature.geometry.type === "LineString"
        ? hit.feature.geometry.coordinates[0]
        : hit.feature.geometry.coordinates[0]?.[0];
  if (!pos) return;
  const id = String(hit.feature.id ?? `${hit.layerId}:sel`);
  const label = hit.feature.properties.name?.trim() || id;
  if (!endpointCatalog.coordinates.has(id)) {
    endpointCatalog.coordinates.set(
      id,
      geoToWorld(
        {
          lon: pos[0],
          lat: pos[1],
          ...(pos[2] !== undefined ? { alt: pos[2] } : {}),
        },
        transform,
      ),
    );
    navState.routeEndpoints = [
      { id, label, category: hit.feature.properties.category },
      ...navState.routeEndpoints,
    ];
  }
  if (role === "start") {
    navState.routeStartId = id;
  } else {
    navState.routeGoalId = id;
  }
}

/** 経路を探索して結果を反映する */
export function runRouteSearch(startId: string, goalId: string): void {
  const plan = findNavigatorRoute(
    roadGraph,
    endpointCatalog,
    startId,
    goalId,
    navState.currentPosition?.yawDeg,
  );
  if (!plan) {
    navState.routePlan = null;
    navState.routeProgress = null;
    navState.noticeMessage =
      roadGraph.edges.length === 0
        ? "経路探索に使える道路・バス路線レイヤーが読み込まれていません。"
        : "指定された 2 地点間の経路が見つかりませんでした。";
    return;
  }
  navState.routePlan = plan;
  navState.noticeMessage = "";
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
