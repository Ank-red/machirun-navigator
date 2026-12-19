/** レイヤーカテゴリ定義・ファイル名自動分類・プロトタイプ汚染防御付き GeoJSON 安全パーサ */

import type {
  LayerCategoryId,
  LayerCategorySpec,
  LngLat,
  MapFeature,
  SupportedGeometry,
} from "./types.ts";

/** プロトタイプ汚染で拒否するキー集合 */
const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

/** カテゴリ別表示仕様レジストリ */
export const LAYER_CATEGORY_SPECS: Record<LayerCategoryId, LayerCategorySpec> =
  {
    "bus-route": {
      id: "bus-route",
      label: "バス路線",
      icon: "route",
      color: "#1e88e5",
      defaultVisible: true,
      sortOrder: 1,
    },
    "bus-stop": {
      id: "bus-stop",
      label: "バス停",
      icon: "directions_bus",
      color: "#ef6c00",
      defaultVisible: true,
      sortOrder: 2,
    },
    public: {
      id: "public",
      label: "公共施設",
      icon: "account_balance",
      color: "#43a047",
      defaultVisible: true,
      sortOrder: 3,
    },
    tourism: {
      id: "tourism",
      label: "観光・名所",
      icon: "photo_camera",
      color: "#8e24aa",
      defaultVisible: true,
      sortOrder: 4,
    },
    shop: {
      id: "shop",
      label: "店舗・商業",
      icon: "storefront",
      color: "#d81b60",
      defaultVisible: false,
      sortOrder: 5,
    },
  };

/** 路線ごとの識別しやすいパレット */
const ROUTE_COLORS = ["#1e88e5", "#00897b", "#5e35b1", "#e53935", "#f4511e"];

/** ファイル名に応じた日本語ラベル対応表 */
const LAYER_LABEL_MAP: ReadonlyArray<readonly [RegExp, string]> = [
  [/^BusRouteAtsunagiViaHospital/i, "あつなぎ線（病院経由）"],
  [/^BusRouteAtsunagiViaKamogai/i, "あつなぎ線（鴨飼経由）"],
  [/^BusRouteCircular/i, "循環線"],
  [/^BusRouteKamogai/i, "鴨飼線"],
  [/^BusStopAtsunagiViaHospital/i, "バス停：あつなぎ線（病院経由）"],
  [/^BusStopAtsunagiViaKamogai/i, "バス停：あつなぎ線（鴨飼経由）"],
  [/^BusStopCircular/i, "バス停：循環線"],
  [/^BusStopKamogai/i, "バス停：鴨飼線"],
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
 * ファイル名からカテゴリを自動判定する
 */
export function classifyLayerFileName(fileName: string): LayerCategoryId {
  const base = fileName.replace(/\.json$/i, "");
  if (/^BusRoute/i.test(base)) return "bus-route";
  if (/^BusStop/i.test(base)) return "bus-stop";
  if (/^TourSpot/i.test(base)) return "tourism";
  if (/^Store/i.test(base)) return "shop";
  return "public";
}

/**
 * ファイル名から表示用日本語ラベルを生成する
 */
export function formatLayerLabel(fileName: string): string {
  const base = fileName.replace(/\.json$/i, "");
  for (const [pattern, label] of LAYER_LABEL_MAP) {
    if (pattern.test(base)) return label;
  }
  return base.replace(/_\d+$/, "").replace(/([a-z])([A-Z])/g, "$1 $2");
}

/**
 * カテゴリとインデックスに応じた描画色を返す
 */
export function pickLayerColor(
  category: LayerCategoryId,
  indexInCategory: number,
): string {
  if (category === "bus-route") {
    return ROUTE_COLORS[indexInCategory % ROUTE_COLORS.length] ?? "#1e88e5";
  }
  return LAYER_CATEGORY_SPECS[category].color;
}

/**
 * 任意の値が安全な LngLat ペアか検証する
 */
function parseLngLat(value: unknown): LngLat | null {
  if (!Array.isArray(value) || value.length < 2) return null;
  const lon = value[0];
  const lat = value[1];
  if (
    typeof lon !== "number" ||
    typeof lat !== "number" ||
    !Number.isFinite(lon) ||
    !Number.isFinite(lat)
  ) {
    return null;
  }
  if (lon < -180 || lon > 180 || lat < -90 || lat > 90) return null;
  return [lon, lat];
}

function parseLngLatArray(value: unknown): LngLat[] | null {
  if (!Array.isArray(value)) return null;
  const coords: LngLat[] = [];
  for (const item of value) {
    const pt = parseLngLat(item);
    if (!pt) return null;
    coords.push(pt);
  }
  return coords.length > 0 ? coords : null;
}

function parseGeometry(raw: unknown): SupportedGeometry | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const type = obj.type;
  const coordinates = obj.coordinates;

  if (type === "Point") {
    const pt = parseLngLat(coordinates);
    return pt ? { type: "Point", coordinates: pt } : null;
  }
  if (type === "LineString") {
    const line = parseLngLatArray(coordinates);
    return line ? { type: "LineString", coordinates: line } : null;
  }
  if (type === "MultiLineString" || type === "Polygon") {
    if (!Array.isArray(coordinates)) return null;
    const lines: LngLat[][] = [];
    for (const ring of coordinates) {
      const parsed = parseLngLatArray(ring);
      if (!parsed) return null;
      lines.push(parsed);
    }
    if (lines.length === 0) return null;
    return type === "MultiLineString"
      ? { type: "MultiLineString", coordinates: lines }
      : { type: "Polygon", coordinates: lines };
  }
  return null;
}

function sanitizeProperties(
  raw: unknown,
): Record<string, string | number | boolean | null> {
  const result: Record<string, string | number | boolean | null> =
    Object.create(null);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return result;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (FORBIDDEN_KEYS.has(key)) continue;
    if (
      value === null ||
      typeof value === "string" ||
      typeof value === "boolean"
    ) {
      result[key] = value;
    } else if (typeof value === "number" && Number.isFinite(value)) {
      result[key] = value;
    }
  }
  return result;
}

const LABEL_CANDIDATE_KEYS = [
  "BusStopName",
  "RouteName",
  "SpotName",
  "StoreName",
  "FacilityName",
  "Name",
  "name",
  "label",
  "title",
];

function extractFeatureLabel(
  properties: Record<string, string | number | boolean | null>,
  fallback: string,
): string {
  for (const key of LABEL_CANDIDATE_KEYS) {
    const val = properties[key];
    if (typeof val === "string" && val.trim().length > 0) {
      return val.trim();
    }
  }
  return fallback;
}

/**
 * 生 JSON 文字列をプロトタイプ汚染防御付きで安全に GeoJSON 地物配列へ変換する
 */
export function parseGeoJsonText(
  rawJson: string,
  layerId: string,
  fallbackLabel = "名称未設定",
): MapFeature[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson, (key, value) => {
      if (FORBIDDEN_KEYS.has(key)) return undefined;
      return value;
    });
  } catch {
    return [];
  }
  return extractFeaturesFromObject(parsed, layerId, fallbackLabel);
}

/**
 * 既にパース済みの GeoJSON オブジェクトから有効な地物だけを抽出する
 */
export function extractFeaturesFromObject(
  parsed: unknown,
  layerId: string,
  fallbackLabel = "名称未設定",
): MapFeature[] {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return [];
  }
  const obj = parsed as Record<string, unknown>;
  const rawList: unknown[] =
    obj.type === "FeatureCollection" && Array.isArray(obj.features)
      ? obj.features
      : obj.type === "Feature"
        ? [obj]
        : [];

  const features: MapFeature[] = [];
  for (let i = 0; i < rawList.length; i += 1) {
    const item = rawList[i];
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const f = item as Record<string, unknown>;
    const geometry = parseGeometry(f.geometry);
    if (!geometry) continue;
    const properties = sanitizeProperties(f.properties);
    const fid =
      typeof properties.fid === "string" || typeof properties.fid === "number"
        ? String(properties.fid)
        : String(i + 1);
    const label = extractFeatureLabel(properties, `${fallbackLabel} #${fid}`);
    features.push({
      id: `${layerId}:${fid}:${i}`,
      geometry,
      properties,
      label,
    });
  }
  return features;
}

/**
 * 全カテゴリの表示順リストを返す
 */
export function listOrderedCategorySpecs(): LayerCategorySpec[] {
  return Object.values(LAYER_CATEGORY_SPECS).sort(
    (a, b) => a.sortOrder - b.sortOrder,
  );
}
