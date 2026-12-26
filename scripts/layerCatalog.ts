/** レガシーレイヤーファイル名の分類・日本語ラベル解決アダプタ（`normalizeMapManifest` 接続用） */

import { MAP_CATEGORY_SPECS } from "@ankred/toolkit-machirun/layers";
import type {
  MapFeature,
  MapFeatureCollection,
  MapLayerCategory,
  MapLayerManifestEntry,
} from "@ankred/toolkit-machirun";

/** 路線ごとの識別しやすい描画色パレット */
const ROUTE_COLORS = ["#1e88e5", "#00897b", "#5e35b1", "#e53935", "#f4511e"];

/** 地物表示名称の探索候補キー（優先順） */
const LABEL_CANDIDATE_KEYS = [
  "name",
  "BusStopName",
  "RouteName",
  "SpotName",
  "StoreName",
  "FacilityName",
  "Name",
  "label",
  "title",
];

/** レガシーファイル名に応じた日本語ラベル対応表 */
const LAYER_LABEL_MAP: ReadonlyArray<readonly [RegExp, string]> = [
  [/^BusRouteAtsunagiViaHospital/i, "あつなぎ線（病院経由）"],
  [/^BusRouteAtsunagiViaKamogai/i, "あつなぎ線（鴨飼経由）"],
  [/^BusRouteCircular/i, "循環線"],
  [/^BusRouteKamogai/i, "鴨飼線"],
  [/^BusStopAtsunagiViaHospital/i, "バス停：あつなぎ線（病院経由）"],
  [/^BusStopAtsunagiViaKamogai/i, "バス停：あつなぎ線（鴨飼経由）"],
  [/^BusStopCircular/i, "バス停：循環線"],
  [/^BusStopKamogai/i, "バス停：鴨飼線"],
  [/^Road/i, "道路"],
  [/^Railway|^Rail|^Train/i, "鉄道路線"],
  [/^KyobaraJinjacho/i, "神社庁"],
  [/^KyobaraPolice/i, "警察施設"],
  [/^KyobaraPrefHighSchools/i, "県立高校"],
  [/^MachibayashiAreaFireDepartment/i, "消防署"],
  [/^MachibayashiCityBusDepots/i, "バス車庫"],
  [/^MachibayashiCityElementarySchools/i, "小学校"],
  [/^MachibayashiCityHall/i, "町林市役所"],
  [/^MachibayashiCityHospitals/i, "病院"],
  [/^MachibayashiCityJuniorHighSchools/i, "中学校"],
  [/^MachibayashiCityPostTelecom/i, "郵便・通信"],
  [/^MachibayashiHelicopter/i, "ヘリポート"],
  [/^TourSpots/i, "観光スポット"],
  [/^StoreBBurger/i, "Bバーガー"],
  [/^StoreCafeSato/i, "カフェ佐藤"],
  [/^StoreConvenienceStoreSixTen/i, "シクステン"],
  [/^StoreConvenienceStoreThreeSoon/i, "スリースーン"],
  [/^StoreDreamMart/i, "ドリームマート"],
  [/^StoreGS/i, "ガソリンスタンド"],
  [/^StoreHotBurger/i, "ホットバーガー"],
  [/^StoreKanakaneShokudo/i, "かなかね食堂"],
  [/^StoreNaokaneDenki/i, "直兼電機"],
  [/^StoreObaraDrugStore/i, "小原ドラッグ"],
  [/^StoreSuperMarketHinode/i, "スーパー日の出"],
  [/^StoreTaishoOil/i, "大正石油"],
  [/^StoreUmekoshiHomeCentre/i, "梅越ホームセンター"],
];

/**
 * ファイル名またはレイヤー ID から汎用 `MapLayerCategory` を判定する
 */
export function classifyLayerFileName(fileName: string): MapLayerCategory {
  const base = fileName.replace(/\.(?:geo)?json$/i, "");
  if (/^BusRoute/i.test(base)) return "bus-route";
  if (/^BusStop/i.test(base)) return "bus-stop";
  if (/^Road/i.test(base)) return "road";
  if (/^Railway|^Rail|^Train|^LineRail/i.test(base)) return "railway";
  if (/^TourSpot/i.test(base)) return "tourism";
  if (/^Store/i.test(base)) return "shop";
  if (/^Landmark/i.test(base)) return "landmark";
  return "public";
}

/**
 * ファイル名から表示用日本語ラベルを生成する
 */
export function formatLayerLabel(fileName: string): string {
  const base = fileName.replace(/\.(?:geo)?json$/i, "");
  for (const [pattern, label] of LAYER_LABEL_MAP) {
    if (pattern.test(base)) return label;
  }
  return base.replace(/_\d+$/, "").replace(/([a-z])([A-Z])/g, "$1 $2");
}

/**
 * カテゴリと連番に応じた描画色を返す
 */
export function pickLayerColor(
  category: MapLayerCategory,
  indexInCategory: number,
): string {
  if (category === "bus-route") {
    return ROUTE_COLORS[indexInCategory % ROUTE_COLORS.length] ?? "#1e88e5";
  }
  return MAP_CATEGORY_SPECS[category].defaultColor;
}

/**
 * `normalizeMapManifest` の `resolveLegacyLayerMeta` コールバックを生成する
 * @param layersBaseUrl レガシー GeoJSON のベースディレクトリ URL（末尾 `/` 推奨）
 */
export function createLegacyLayerMetaResolver(
  layersBaseUrl: string = "/local-map/layers/",
): (layerId: string) => Partial<MapLayerManifestEntry> {
  const base = layersBaseUrl.endsWith("/")
    ? layersBaseUrl
    : `${layersBaseUrl}/`;
  const counts = new Map<MapLayerCategory, number>();

  return (layerId: string): Partial<MapLayerManifestEntry> => {
    const cleanId = layerId.replace(/^.*[\\/]/, "");
    const category = classifyLayerFileName(cleanId);
    const idx = counts.get(category) ?? 0;
    counts.set(category, idx + 1);
    const spec = MAP_CATEGORY_SPECS[category];
    return {
      name: formatLayerLabel(cleanId),
      category,
      url: `${base}${encodeURIComponent(cleanId)}`,
      color: pickLayerColor(category, idx),
      zIndex: spec.zIndex,
      defaultVisible: category === "shop" ? false : spec.defaultVisible,
    };
  };
}

function resolveEnrichedFeatureId(feature: MapFeature, idx: number): string {
  if (typeof feature.id === "string" || typeof feature.id === "number") {
    return String(feature.id);
  }
  if (
    typeof feature.properties.fid === "string" ||
    typeof feature.properties.fid === "number"
  ) {
    return String(feature.properties.fid);
  }
  return String(idx + 1);
}

/**
 * 検証済み GeoJSON 地物群に、共通 UI（`MapCanvas` / `MapFeatureSheet`）向けの
 * `name` / `category` / `id` 属性を非破壊的に補完する
 */
export function enrichFeatureCollectionProperties(
  collection: MapFeatureCollection,
  layerId: string,
  fallbackLabel: string,
  category: MapLayerCategory,
): MapFeatureCollection {
  const features: MapFeature[] = collection.features.map((feature, idx) => {
    const existingName = pickFeatureName(feature.properties);
    const fid = resolveEnrichedFeatureId(feature, idx);
    return {
      ...feature,
      id: `${layerId}:${fid}:${idx}`,
      properties: {
        ...feature.properties,
        name: existingName || `${fallbackLabel} #${fid}`,
        category: feature.properties.category ?? category,
      },
    };
  });
  return { type: "FeatureCollection", features };
}

function pickFeatureName(properties: Record<string, unknown>): string {
  for (const key of LABEL_CANDIDATE_KEYS) {
    const val = properties[key];
    if (typeof val === "string" && val.trim().length > 0) {
      return val.trim();
    }
  }
  return "";
}
