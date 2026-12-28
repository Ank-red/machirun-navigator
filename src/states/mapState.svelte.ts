/** クラウド地図・背景・座標変換・境界・カメラ視点のリアクティブ状態管理（Svelte 5 Runes クラス） */

import type {
  GeoBounds,
  GeoPoint,
  MapBackgroundConfig,
  MapBasemapEntry,
  MapLayerSource,
  MapOrientationMode,
  PositionSnapshot,
  RoadGraph,
  WorldBounds3D,
  WorldCoordinateTransform,
} from "@ankred/toolkit-machirun";
import type { CloudMapBundle } from "@ankred/toolkit-machirun/cloud";
import { fetchCloudMapBundle } from "@ankred/toolkit-machirun/cloud";
import { computeGeoBoundsFromFeatures } from "@ankred/toolkit-machirun/geo";
import { basemapToBackgroundConfig } from "@ankred/toolkit-machirun/layers";
import { CLOUD_MAP_CATALOG_URL } from "../core/cloudConfig.ts";
import type { SearchCategoryChipId } from "../core/mapSearch.ts";
import {
  applyCategoryChipLayerVisibility,
  applyInitialBasemapVisibility,
} from "../core/mapSearch.ts";
import {
  createFallbackCoordinateTransform,
  DEFAULT_GEO_BOUNDS,
  estimateZoomForBounds,
} from "../core/mapSources.ts";
import {
  buildTelemetryValidBounds,
  clampCenterToBounds,
  computeOrientationToggle,
  extractManifestWorldBounds,
  mergeReloadedLayerVisibility,
  resolveFitAllBounds,
  resolveManifestBasemaps,
  resolveMapMaxBounds,
  resolveNextBasemapId,
  resolveReloadViewportDecision,
} from "../core/mapViewport.ts";

const EMPTY_ROAD_GRAPH: RoadGraph = { schemaVersion: 1, nodes: [], edges: [] };
const initialTransform = createFallbackCoordinateTransform(DEFAULT_GEO_BOUNDS);

/** 地図読込エラー種別に応じた利用者向け案内文を組み立てる */
function formatMapLoadError(err: unknown): string {
  if (err instanceof SyntaxError) {
    return "地図データの形式が不正でした。時間をおいて再試行してください。";
  }
  if (err instanceof Error) {
    const msg = err.message;
    if (/schema|manifest|geojson|json|形式|不正|invalid/i.test(msg)) {
      return "地図データの形式を検証できませんでした。データ更新をお待ちください。";
    }
  }
  return "地図データを読み込めませんでした。通信状態を確認のうえ、再試行してください。";
}

function resolveInitialBundleCenter(
  bundle: CloudMapBundle,
  manifestWorldBounds: GeoBounds | undefined,
): GeoPoint {
  if (bundle.world?.defaultCenter) {
    return bundle.world.defaultCenter;
  }
  if (manifestWorldBounds) {
    return {
      lon: (manifestWorldBounds.minLon + manifestWorldBounds.maxLon) * 0.5,
      lat: (manifestWorldBounds.minLat + manifestWorldBounds.maxLat) * 0.5,
    };
  }
  return bundle.center;
}

function buildFetchCloudMapParams(options: LoadCloudMapOptions) {
  return {
    catalogUrl: options.catalogUrl ?? CLOUD_MAP_CATALOG_URL,
    ...(options.bustCache ? { bustCache: true } : {}),
    ...(options.fetchFn ? { fetchFn: options.fetchFn } : {}),
  };
}

/** `MapState.loadCloudMap` のオプション */
export interface LoadCloudMapOptions {
  readonly bustCache?: boolean;
  readonly preserveViewport?: boolean;
  readonly activeCategoryChipId?: SearchCategoryChipId | null;
  readonly fetchFn?: typeof fetch;
  readonly catalogUrl?: string;
}

/** `MapState.loadCloudMap` 成功時に呼び出し元へ返す反映情報 */
export interface LoadedCloudMapOutcome {
  readonly bundle: CloudMapBundle;
  readonly isReload: boolean;
}

/** 地図表示・レイヤー・境界・カメラ・道路グラフを一元管理する状態クラス */
class MapState {
  loading = $state(false);
  errorMessage = $state("");
  noticeMessage = $state("");
  worldName = $state("");
  manifestGeneratedAt = $state("");
  dataVersion = $state("");
  activeBasemapId = $state("");
  center = $state<GeoPoint>({
    lon: (DEFAULT_GEO_BOUNDS.minLon + DEFAULT_GEO_BOUNDS.maxLon) * 0.5,
    lat: (DEFAULT_GEO_BOUNDS.minLat + DEFAULT_GEO_BOUNDS.maxLat) * 0.5,
  });
  zoom = $state(14);
  bearingDeg = $state(0);
  orientationMode = $state<MapOrientationMode>("north-up");
  followPosition = $state(false);

  layers = $state.raw<MapLayerSource[]>([]);
  basemaps = $state.raw<MapBasemapEntry[]>([]);
  roadGraph = $state.raw<RoadGraph>(EMPTY_ROAD_GRAPH);
  coordinateTransform = $state.raw<WorldCoordinateTransform>(initialTransform);
  maxBounds = $state.raw<GeoBounds>(DEFAULT_GEO_BOUNDS);
  activeWorldBounds = $state.raw<GeoBounds | null>(null);

  /** 選択中背景 ID と背景定義一覧から導出する描画設定 */
  readonly background = $derived.by<MapBackgroundConfig>(() => {
    const target = this.basemaps.find(
      (entry) => entry.id === this.activeBasemapId,
    );
    return target ? basemapToBackgroundConfig(target) : { kind: "none" };
  });

  /** 現在の地図境界と座標変換から導出するテレメトリ 3D 許容境界 */
  readonly validBounds3D = $derived<WorldBounds3D>(
    buildTelemetryValidBounds(
      this.activeWorldBounds ?? this.maxBounds,
      this.coordinateTransform,
    ),
  );

  #requestSeq = 0;
  #hasInitializedViewport = false;
  #initialFitBoundsPending: GeoBounds | null = null;

  /** 初回読込時に保留された `fitToBounds` 境界を 1 回だけ消費して返す */
  consumeInitialFitBounds(): GeoBounds | null {
    const bounds = this.#initialFitBoundsPending;
    this.#initialFitBoundsPending = null;
    return bounds;
  }

  /**
   * クラウド地図カタログを取得し、全派生値の算出完了後にアトミック反映する
   *
   * `bustCache: true` は読込中でも新世代リクエストとして開始し、古い応答を破棄する。
   */
  async loadCloudMap(
    options: LoadCloudMapOptions = {},
  ): Promise<LoadedCloudMapOutcome | null> {
    if (!options.bustCache && this.loading) return null;

    const requestId = ++this.#requestSeq;
    const isReload =
      this.#hasInitializedViewport || options.preserveViewport === true;

    this.loading = true;
    this.errorMessage = "";
    this.noticeMessage = "";

    try {
      const bundle = await fetchCloudMapBundle(
        buildFetchCloudMapParams(options),
      );
      if (requestId !== this.#requestSeq) return null;

      const baseLayers = applyInitialBasemapVisibility(bundle.layers);
      const chipApplied = applyCategoryChipLayerVisibility(
        baseLayers,
        options.activeCategoryChipId ?? null,
      );
      const nextLayers = mergeReloadedLayerVisibility(
        chipApplied,
        this.layers,
        isReload,
      );
      const nextBasemaps = resolveManifestBasemaps(bundle.manifest);
      const nextActiveBasemapId = resolveNextBasemapId(
        nextBasemaps,
        this.activeBasemapId,
        bundle.manifest.defaultBasemapId,
      );
      const manifestWorldBounds = extractManifestWorldBounds(bundle.manifest);
      const nextMaxBounds = resolveMapMaxBounds(
        bundle.manifest.bounds,
        bundle.coordinateTransform,
        nextLayers,
        manifestWorldBounds,
      );
      const initialBundleCenter = resolveInitialBundleCenter(
        bundle,
        manifestWorldBounds,
      );
      const viewportDecision = resolveReloadViewportDecision({
        hasInitializedViewport: this.#hasInitializedViewport,
        preserveViewport: options.preserveViewport,
        current: {
          center: this.center,
          zoom: this.zoom,
          bearingDeg: this.bearingDeg,
        },
        bundleCenter: initialBundleCenter,
        bundleZoom: bundle.zoom,
        maxBounds: nextMaxBounds,
      });

      this.roadGraph = bundle.roadGraph;
      this.layers = nextLayers;
      this.basemaps = nextBasemaps;
      this.activeBasemapId = nextActiveBasemapId;
      this.coordinateTransform = bundle.coordinateTransform;
      this.activeWorldBounds = manifestWorldBounds ?? null;
      this.maxBounds = nextMaxBounds;
      this.#hasInitializedViewport = viewportDecision.hasInitializedViewport;
      this.center = viewportDecision.camera.center;
      this.zoom = viewportDecision.camera.zoom;
      this.bearingDeg = viewportDecision.camera.bearingDeg;
      if (viewportDecision.shouldFitInitialBounds) {
        this.#initialFitBoundsPending = nextMaxBounds;
      }
      this.worldName = bundle.world?.name ?? "";
      this.dataVersion = bundle.manifest.dataVersion ?? "";
      this.manifestGeneratedAt = bundle.manifest.generatedAt;

      if (isReload && options.bustCache) {
        this.noticeMessage = "最新の地図データに更新しました。";
      }
      return { bundle, isReload };
    } catch (err) {
      if (requestId === this.#requestSeq) {
        this.errorMessage = formatMapLoadError(err);
      }
      return null;
    } finally {
      if (requestId === this.#requestSeq) {
        this.loading = false;
      }
    }
  }

  /** レイヤーの表示状態を切り替える（`$state.raw` 向けに新配列へ置換） */
  setLayerVisible(layerId: string, visible: boolean): void {
    const idx = this.layers.findIndex((layer) => layer.entry.id === layerId);
    const target = idx >= 0 ? this.layers[idx] : undefined;
    if (!target || target.visible === visible) return;
    this.layers = this.layers.map((layer, i) =>
      i === idx ? { ...layer, visible } : layer,
    );
  }

  /** カテゴリチップに連動したレイヤー可視性を適用する */
  applyChipLayerVisibility(chipId: SearchCategoryChipId | null): void {
    this.layers = applyCategoryChipLayerVisibility(this.layers, chipId);
  }

  /** アクティブな背景地図 ID を切り替える（`background` は `$derived` で自動更新） */
  setActiveBasemapId(basemapId: string): void {
    const exists = this.basemaps.some((entry) => entry.id === basemapId);
    this.activeBasemapId = exists ? basemapId : "";
  }

  /** 表示中の全レイヤー（または `worldBounds`）へカメラをフィットする */
  fitAllVisibleLayers(): void {
    this.followPosition = false;
    const visible = this.layers.filter((l) => l.visible);
    const target = visible.length > 0 ? visible : this.layers;
    const featureBounds = computeGeoBoundsFromFeatures(
      target.map((l) => l.collection),
    );
    this.fitCameraToBounds(
      resolveFitAllBounds(
        this.activeWorldBounds,
        featureBounds,
        this.maxBounds,
      ),
    );
  }

  /** 指定した地理境界へカメラ中心・ズームをフィットする */
  fitCameraToBounds(bounds: GeoBounds, zoomOffset: number = 0): void {
    this.center = clampCenterToBounds(
      {
        lon: (bounds.minLon + bounds.maxLon) * 0.5,
        lat: (bounds.minLat + bounds.maxLat) * 0.5,
      },
      this.maxBounds,
    );
    this.zoom = Math.max(
      2,
      Math.min(
        18,
        Math.round((estimateZoomForBounds(bounds) + zoomOffset) * 10) / 10,
      ),
    );
  }

  /** 地図回転追従モード（北が上 / 進行方向が上）を切り替える */
  toggleOrientationMode(currentPosition: PositionSnapshot | null): void {
    const next = computeOrientationToggle(
      this.orientationMode,
      this.bearingDeg,
      currentPosition,
    );
    this.orientationMode = next.orientationMode;
    this.bearingDeg = next.bearingDeg;
  }
}

/** アプリ全体で共有する地図状態シングルトン */
export const mapState = new MapState();
