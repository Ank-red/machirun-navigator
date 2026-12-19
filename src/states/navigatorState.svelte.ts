/** マップレイヤー状態・検索・選択地物・背景タイル・テーマ制御の一元管理 */

import {
  getThemeModeIcon,
  getThemeModeLabel,
  ThemeController,
} from "@ankred/toolkit-ui/theme";
import {
  classifyLayerFileName,
  formatLayerLabel,
  LAYER_CATEGORY_SPECS,
  parseGeoJsonText,
  pickLayerColor,
} from "../core/layerCatalog.ts";
import type {
  GeoBounds,
  LayerCategoryId,
  LocalMapManifest,
  MapLayer,
  MapSourceConfig,
  SelectedFeatureRef,
  TileLayerConfig,
} from "../core/types.ts";

const DEFAULT_SOURCE: MapSourceConfig = {
  kind: "local",
  label: "ローカルマップ (/local-map/)",
  manifestUrl: "/local-map/manifest.json",
  layersBaseUrl: "/local-map/layers/",
};

const themeController = new ThemeController({
  storageKey: "machirun_navigator_theme_mode",
  defaultMode: "system",
  allowSystem: true,
});

/** ナビゲーター全体のリアクティブ状態 */
export const navState = $state({
  loading: false,
  errorMessage: "",
  activeTab: "map" as "map" | "guide",
  source: { ...DEFAULT_SOURCE } as MapSourceConfig,
  manifestGeneratedAt: "",
  layers: [] as MapLayer[],
  searchQuery: "",
  selected: null as SelectedFeatureRef | null,
  tileConfig: null as TileLayerConfig | null,
  tileOpacity: 0.75,
  showGrid: true,
  fitRequestId: 0,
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

/** テーマモードを切り替える（light → dark → system） */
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

function buildLayer(
  fileName: string,
  rawJson: string,
  source: "manifest" | "local-upload",
  indexInCategory: number,
): MapLayer | null {
  const category = classifyLayerFileName(fileName);
  const label = formatLayerLabel(fileName);
  const id = `${source}:${fileName}`;
  const features = parseGeoJsonText(rawJson, id, label);
  if (features.length === 0) return null;

  return {
    id,
    fileName,
    label,
    category,
    color: pickLayerColor(category, indexInCategory),
    visible: LAYER_CATEGORY_SPECS[category].defaultVisible,
    features,
    source,
  };
}

/** manifest.json からローカル／リモートレイヤー群を読み込む */
export async function loadManifestLayers(
  source: MapSourceConfig = navState.source,
): Promise<void> {
  navState.loading = true;
  navState.errorMessage = "";
  navState.source = { ...source };

  try {
    const res = await fetch(source.manifestUrl, { cache: "no-store" });
    if (!res.ok) {
      navState.layers = [];
      navState.tileConfig = null;
      navState.manifestGeneratedAt = "";
      navState.errorMessage =
        "ローカルマップの manifest.json が見つかりません。bun run sync:local-map を実行するか、パネルから GeoJSON を追加してください。";
      return;
    }

    const manifest = (await res.json()) as LocalMapManifest;
    navState.manifestGeneratedAt = manifest.generatedAt ?? "";
    navState.tileConfig = manifest.tiles ?? null;
    if (
      manifest.tiles &&
      typeof manifest.tiles.opacity === "number" &&
      Number.isFinite(manifest.tiles.opacity)
    ) {
      navState.tileOpacity = Math.max(0, Math.min(1, manifest.tiles.opacity));
    }

    const counts: Record<LayerCategoryId, number> = {
      "bus-route": 0,
      "bus-stop": 0,
      public: 0,
      tourism: 0,
      shop: 0,
    };

    const loaded: MapLayer[] = [];
    for (const entry of manifest.layers ?? []) {
      const url = `${source.layersBaseUrl}${encodeURIComponent(entry.fileName)}`;
      const layerRes = await fetch(url, { cache: "no-store" });
      if (!layerRes.ok) continue;
      const rawJson = await layerRes.text();
      const cat = classifyLayerFileName(entry.fileName);
      const layer = buildLayer(
        entry.fileName,
        rawJson,
        "manifest",
        counts[cat],
      );
      if (layer) {
        counts[cat] += 1;
        loaded.push(layer);
      }
    }

    navState.layers = loaded;
    navState.selected = null;
    navState.fitRequestId += 1;
  } catch (err) {
    navState.errorMessage = `マップデータの読み込みに失敗しました: ${String(err)}`;
  } finally {
    navState.loading = false;
  }
}

/** カテゴリ全体の表示状態を切り替える */
export function setCategoryVisible(
  category: LayerCategoryId,
  visible: boolean,
): void {
  for (const layer of navState.layers) {
    if (layer.category === category) {
      layer.visible = visible;
    }
  }
}

/** 単一レイヤーの表示状態を反転する */
export function toggleLayerVisible(layerId: string): void {
  const target = navState.layers.find((layer) => layer.id === layerId);
  if (target) {
    target.visible = !target.visible;
  }
}

/** 全体表示フィットをリクエストする */
export function requestFitToLayers(): void {
  navState.fitRequestId += 1;
}

/** ブラウザ選択のローカル GeoJSON ファイルを追加読込する */
export async function addLocalGeoJsonFiles(files: FileList): Promise<number> {
  let added = 0;
  for (const file of Array.from(files)) {
    const rawJson = await file.text();
    const cat = classifyLayerFileName(file.name);
    const sameCatCount = navState.layers.filter(
      (l) => l.category === cat,
    ).length;
    const layer = buildLayer(file.name, rawJson, "local-upload", sameCatCount);
    if (!layer) continue;
    layer.visible = true;
    const existingIdx = navState.layers.findIndex((l) => l.id === layer.id);
    if (existingIdx >= 0) {
      navState.layers[existingIdx] = layer;
    } else {
      navState.layers.push(layer);
    }
    added += 1;
  }
  if (added > 0) {
    navState.fitRequestId += 1;
  }
  return added;
}

/** ブラウザ選択のローカル画像を背景オルソタイルとして設定する */
export function setLocalOverlayImage(file: File, bounds: GeoBounds): void {
  if (
    navState.tileConfig?.kind === "image" &&
    navState.tileConfig.url.startsWith("blob:")
  ) {
    URL.revokeObjectURL(navState.tileConfig.url);
  }
  const url = URL.createObjectURL(file);
  navState.tileConfig = {
    kind: "image",
    name: file.name,
    url,
    bounds,
    opacity: navState.tileOpacity,
  };
}

/** XYZ タイルテンプレート URL を背景に設定する */
export function setXyzTileTemplate(urlTemplate: string): void {
  const trimmed = urlTemplate.trim();
  if (!trimmed) {
    navState.tileConfig = null;
    return;
  }
  navState.tileConfig = {
    kind: "xyz",
    name: "カスタム XYZ タイル",
    urlTemplate: trimmed,
    opacity: navState.tileOpacity,
  };
}

/** 検索クエリに一致する地物候補を返す */
export function getFilteredSearchHits(limit = 30): SelectedFeatureRef[] {
  const q = navState.searchQuery.trim().toLowerCase();
  if (!q) return [];
  const hits: SelectedFeatureRef[] = [];
  for (const layer of navState.layers) {
    for (const feature of layer.features) {
      if (
        feature.label.toLowerCase().includes(q) ||
        layer.label.toLowerCase().includes(q)
      ) {
        hits.push({
          layerId: layer.id,
          layerLabel: layer.label,
          category: layer.category,
          feature,
        });
        if (hits.length >= limit) return hits;
      }
    }
  }
  return hits;
}
