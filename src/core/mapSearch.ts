/** ベースマップ初期表示制御および検索駆動カテゴリチップ・横断検索アダプタ */

import type {
  GeoPoint,
  GeoPosition,
  MapFeature,
  MapFeatureHit,
  MapLayerCategory,
  MapLayerSource,
  MapSearchResult,
  PositionSnapshot,
  WorldCoordinateTransform,
} from "@ankred/toolkit-machirun";
import { worldToGeo } from "@ankred/toolkit-machirun/geo";
import { searchMapFeatures } from "@ankred/toolkit-machirun/layers";

/** ワンタップ検索カテゴリチップの識別子 */
export type SearchCategoryChipId =
  | "public-hospital"
  | "shopping"
  | "dining"
  | "gas"
  | "bus-transit"
  | "tourism-shrine";

/** 検索カテゴリチップの宣言的定義 */
export interface SearchCategoryChipSpec {
  /** チップ一意 ID */
  readonly id: SearchCategoryChipId;
  /** UI 表示ラベル */
  readonly label: string;
  /** Material Symbols アイコン名 */
  readonly icon: string;
  /** カテゴリ一致のみで採用する対象カテゴリ一覧 */
  readonly alwaysIncludeCategories: readonly MapLayerCategory[];
  /** キーワード一致を併用する追加カテゴリ一覧 */
  readonly keywordMatchCategories?: readonly MapLayerCategory[];
  /** 追加カテゴリ一致時（および絞り込み時）に照合する正規表現 */
  readonly keywordPattern?: RegExp;
  /** 一致時に除外する正規表現 */
  readonly excludePattern?: RegExp;
  /** チップの ON/OFF に連動してレイヤー可視性を切り替えるカテゴリ一覧 */
  readonly toggleLayerCategories?: readonly MapLayerCategory[];
}

/** 検索結果リストの既定表示上限件数 */
const DEFAULT_SEARCH_RESULT_LIMIT = 40;

/** 地図ピン強調表示の既定上限件数 */
const DEFAULT_HIGHLIGHT_LIMIT = 100;

/** 検索参照座標の量子化グリッド間隔（メートル） */
export const SEARCH_REFERENCE_GRID_M = 25;

/** 飲食店舗判定パターン */
const DINING_PATTERN =
  /バーガー|カフェ|食堂|飲食|レストラン|喫茶|パン|ラーメン|弁当|burger|cafe|shokudo|dining|food/i;

/** ガソリンスタンド判定パターン */
const GAS_PATTERN =
  /ガソリン|石油|給油|(?<![a-z])gs(?![a-z])|gas|oil|fuel|storegs/i;

/** 観光・神社判定パターン */
const TOURISM_SHRINE_PATTERN =
  /神社|神宮|大社|寺院|観光|スポット|鳥居|jinjacho|shrine|temple|tour/i;

/** バス・路線名検索を意図する語句パターン */
const BUS_ROUTE_QUERY_PATTERN =
  /バス|停留所|路線|経由|循環|熱凪線|鴨飼線|営業所|操車場|bus|route/i;

/** 日本語の一般施設検索語に対する同義語クエリ展開ルール */
const QUERY_SYNONYM_RULES: ReadonlyArray<{
  readonly pattern: RegExp;
  readonly expansions: readonly string[];
}> = [
  { pattern: /カフェ|喫茶|コーヒー/i, expansions: ["cafe"] },
  {
    pattern: /ガソリン(?:スタンド)?|給油(?:所)?/i,
    expansions: ["石油", "gs"],
  },
  { pattern: /薬局|くすり|薬/i, expansions: ["ドラッグストア"] },
  { pattern: /ハンバーガー/i, expansions: ["バーガー"] },
  { pattern: /電車|鉄道/i, expansions: ["駅"] },
];

/** 既定ベースマップとして表示するレイヤー名・ID 判定パターン */
const BASEMAP_LAYER_PATTERNS: readonly RegExp[] = [
  /buildings?_?machibayashi/i,
  /roads?_?machibayashi/i,
  /railways?_?machibayashi/i,
];

/** 検索カテゴリチップの宣言的レジストリ */
export const SEARCH_CATEGORY_SPECS: Record<
  SearchCategoryChipId,
  SearchCategoryChipSpec
> = {
  "public-hospital": {
    id: "public-hospital",
    label: "公共・病院",
    icon: "local_hospital",
    alwaysIncludeCategories: ["public"],
  },
  shopping: {
    id: "shopping",
    label: "買物・コンビニ",
    icon: "shopping_bag",
    alwaysIncludeCategories: ["shop"],
    excludePattern: new RegExp(
      `${DINING_PATTERN.source}|${GAS_PATTERN.source}`,
      "i",
    ),
  },
  dining: {
    id: "dining",
    label: "飲食",
    icon: "restaurant",
    alwaysIncludeCategories: [],
    keywordMatchCategories: ["shop", "landmark"],
    keywordPattern: DINING_PATTERN,
  },
  gas: {
    id: "gas",
    label: "ガソリン",
    icon: "local_gas_station",
    alwaysIncludeCategories: [],
    keywordMatchCategories: ["shop", "public", "landmark"],
    keywordPattern: GAS_PATTERN,
  },
  "bus-transit": {
    id: "bus-transit",
    label: "バス路線・停留所",
    icon: "directions_bus",
    alwaysIncludeCategories: ["bus-stop", "bus-route"],
    toggleLayerCategories: ["bus-route"],
  },
  "tourism-shrine": {
    id: "tourism-shrine",
    label: "観光・神社",
    icon: "temple_buddhist",
    alwaysIncludeCategories: ["tourism"],
    keywordMatchCategories: ["public", "landmark"],
    keywordPattern: TOURISM_SHRINE_PATTERN,
  },
};

/** UI 表示順の検索カテゴリチップ一覧 */
export const SEARCH_CATEGORY_ORDER: readonly SearchCategoryChipId[] = [
  "public-hospital",
  "shopping",
  "dining",
  "gas",
  "bus-transit",
  "tourism-shrine",
];

/** 量子化済み検索参照座標と差分比較用キー */
export interface QuantizedSearchReference {
  /** 25m グリッドセルを一意に識別するキー */
  readonly key: string;
  /** 距離順ソートへ渡す量子化済み地理座標 `[lon, lat]` */
  readonly point: GeoPosition;
}

/**
 * 検索距離ソート用の参照座標を 25m グリッドへ量子化して返す
 *
 * 現在地がある場合はワールド座標 `(x, z)` を、ない場合は地図中心 `(lon, lat)` を `gridM`
 * 間隔で丸めることで、微小移動による全レイヤー検索の再実行を抑止する。
 */
export function resolveQuantizedSearchReference(
  currentPosition: PositionSnapshot | null,
  mapCenter: GeoPoint,
  transform: WorldCoordinateTransform,
  gridM: number = SEARCH_REFERENCE_GRID_M,
): QuantizedSearchReference {
  const stepM =
    Number.isFinite(gridM) && gridM > 0 ? gridM : SEARCH_REFERENCE_GRID_M;
  if (
    currentPosition &&
    Number.isFinite(currentPosition.x) &&
    Number.isFinite(currentPosition.z)
  ) {
    const qx = Math.round(currentPosition.x / stepM) * stepM;
    const qz = Math.round(currentPosition.z / stepM) * stepM;
    const geo = worldToGeo({ x: qx, y: currentPosition.y, z: qz }, transform);
    if (Number.isFinite(geo.lon) && Number.isFinite(geo.lat)) {
      return {
        key: `w:${qx},${qz}`,
        point: [geo.lon, geo.lat],
      };
    }
  }

  const lonStep =
    Number.isFinite(transform.metersPerDegreeLon) &&
    transform.metersPerDegreeLon > 0
      ? stepM / transform.metersPerDegreeLon
      : 0;
  const latStep =
    Number.isFinite(transform.metersPerDegreeLat) &&
    transform.metersPerDegreeLat > 0
      ? stepM / transform.metersPerDegreeLat
      : 0;

  if (lonStep > 0 && latStep > 0) {
    const lonIdx = Math.round(mapCenter.lon / lonStep);
    const latIdx = Math.round(mapCenter.lat / latStep);
    return {
      key: `c:${lonIdx},${latIdx}`,
      point: [lonIdx * lonStep, latIdx * latStep],
    };
  }

  return {
    key: `r:${mapCenter.lon.toFixed(4)},${mapCenter.lat.toFixed(4)}`,
    point: [mapCenter.lon, mapCenter.lat],
  };
}

/**
 * 対象レイヤーが既定ベースマップ（建物・道路）に該当するか判定する
 *
 * @param layer 判定対象レイヤー
 * @returns 町林市の建物・道路レイヤーであれば `true`
 */
function isNamedBasemapLayer(layer: MapLayerSource): boolean {
  return BASEMAP_LAYER_PATTERNS.some(
    (pattern) => pattern.test(layer.entry.id) || pattern.test(layer.entry.name),
  );
}

/**
 * 初期表示用にベースマップ（建物・道路・鉄道路線）のみ可視化する
 *
 * 名称一致レイヤーが 1 件も存在しない場合は `building` / `road` / `railway` カテゴリへフォールバックする。
 *
 * @param layers 読み込み済みレイヤー配列
 * @returns 初期可視状態を適用した新規レイヤー配列
 */
export function applyInitialBasemapVisibility(
  layers: readonly MapLayerSource[],
): MapLayerSource[] {
  const hasNamedBasemap = layers.some(isNamedBasemapLayer);
  return layers.map((layer) => ({
    ...layer,
    visible: hasNamedBasemap
      ? isNamedBasemapLayer(layer) || layer.entry.category === "railway"
      : layer.entry.category === "building" ||
        layer.entry.category === "road" ||
        layer.entry.category === "railway",
  }));
}

/**
 * チップ選択状態に応じたレイヤー可視性更新を適用する
 *
 * `bus-transit` 選択時は `bus-route` レイヤーを表示し、解除時は非表示へ戻す。
 *
 * @param layers 現在のレイヤー配列
 * @param activeChipId 現在アクティブなカテゴリチップ ID（未選択時は `null`）
 * @returns 可視性を反映した新規レイヤー配列（変更不要ならそのまま返す）
 */
export function applyCategoryChipLayerVisibility(
  layers: readonly MapLayerSource[],
  activeChipId: SearchCategoryChipId | null,
): MapLayerSource[] {
  const toggledCategories = new Set<MapLayerCategory>();
  for (const spec of Object.values(SEARCH_CATEGORY_SPECS)) {
    if (spec.toggleLayerCategories) {
      for (const cat of spec.toggleLayerCategories) {
        toggledCategories.add(cat);
      }
    }
  }
  if (toggledCategories.size === 0) return [...layers];

  const activeSpec = activeChipId ? SEARCH_CATEGORY_SPECS[activeChipId] : null;
  const showCategories = new Set<MapLayerCategory>(
    activeSpec?.toggleLayerCategories ?? [],
  );

  return layers.map((layer) => {
    if (!toggledCategories.has(layer.entry.category)) {
      return layer;
    }
    const nextVisible = showCategories.has(layer.entry.category);
    return layer.visible === nextVisible
      ? layer
      : { ...layer, visible: nextVisible };
  });
}

/** 横断検索実行時の距離基準点および件数上限オプション */
export interface NavigatorPlaceSearchOptions {
  readonly referencePoint?: GeoPosition;
  readonly limit?: number;
}

function isPlaceSearchOptions(
  val: GeoPosition | NavigatorPlaceSearchOptions | undefined,
): val is NavigatorPlaceSearchOptions {
  return (
    typeof val === "object" &&
    val !== null &&
    !("lon" in val) &&
    !("lat" in val)
  );
}

/**
 * 地物が利用者向けの場所・施設検索対象であるか判定する
 *
 * 経路スナップ用の内部アンカー（`featureKind === "entrance"` / `Entrances_*`）および
 * 道路セグメント（`featureKind === "road"`）は施設検索結果から除外する。
 *
 * @param layerId 所属レイヤー ID
 * @param feature 判定対象の地物
 * @returns 場所検索対象であれば `true`
 */
export function isSearchablePlaceFeature(
  layerId: string,
  feature: MapFeature,
): boolean {
  const kind = feature.properties.featureKind;
  if (kind === "entrance" || kind === "road") {
    return false;
  }
  return !/^entrances?_/i.test(layerId);
}

/**
 * 地図クリックで非表示の施設入口アンカー（`featureKind === "entrance"`）が逆引きされた際、対応する本来の施設地物へ解決する
 *
 * 入口候補レイヤー自体が明示的に可視化されている場合は入口アンカー自身の詳細表示を維持する。
 *
 * @param hit `MapCanvas` から通知された地物ヒット（解除時は `null`）
 * @param layers 読み込み済み全レイヤー配列
 * @returns 解決済みの地物ヒット
 */
export function resolveSelectedFeatureHit(
  hit: MapFeatureHit | null,
  layers: readonly MapLayerSource[],
): MapFeatureHit | null {
  if (!hit) return null;
  if (hit.feature.properties.featureKind !== "entrance") return hit;

  const hitLayer = layers.find((layer) => layer.entry.id === hit.layerId);
  if (hitLayer?.visible) return hit;

  const rawTarget = hit.feature.properties["targetFeatureName"];
  const targetName = typeof rawTarget === "string" ? rawTarget.trim() : "";
  if (!targetName) return hit;

  for (const layer of layers) {
    if (!isSearchablePlaceLayer(layer)) continue;
    for (const feature of layer.collection.features) {
      if (!isSearchablePlaceFeature(layer.entry.id, feature)) continue;
      if (extractFeatureDisplayName(feature) === targetName) {
        return {
          layerId: layer.entry.id,
          feature,
          distancePx: hit.distancePx,
          geometryType: feature.geometry.type,
        };
      }
    }
  }
  return hit;
}

function isSearchablePlaceLayer(layer: MapLayerSource): boolean {
  return (
    layer.entry.category !== "road" &&
    layer.entry.category !== "building" &&
    !/^entrances?_/i.test(layer.entry.id)
  );
}

function extractFeatureDisplayName(feature: MapFeature): string {
  const props = feature.properties;
  for (const key of [
    "name",
    "StoreName",
    "SpotName",
    "BusStopName",
    "StationName",
    "SchoolName",
    "HospitalName",
    "PostOfficeName",
    "JinjaName",
    "FieldName",
    "Name",
  ]) {
    const val = props[key];
    if (typeof val === "string" && val.trim().length > 0) {
      return val.trim();
    }
  }
  return "";
}

function expandSearchQueries(trimmedQuery: string): string[] {
  if (!trimmedQuery) return [""];
  const queries = [trimmedQuery];
  for (const rule of QUERY_SYNONYM_RULES) {
    if (!rule.pattern.test(trimmedQuery)) continue;
    for (const alt of rule.expansions) {
      if (!queries.includes(alt)) {
        queries.push(alt);
      }
    }
  }
  return queries;
}

function normalizeForLooseMatch(text: string): string {
  const nfkc = text.normalize("NFKC").toLowerCase();
  let out = "";
  for (let i = 0; i < nfkc.length; i += 1) {
    const code = nfkc.charCodeAt(i);
    out +=
      code >= 0x30a1 && code <= 0x30f6
        ? String.fromCharCode(code - 0x60)
        : (nfkc[i] ?? "");
  }
  return out.trim();
}

function matchesBusStopOwnIdentity(
  item: MapSearchResult,
  queries: readonly string[],
): boolean {
  const props = item.feature.properties;
  const ownText = normalizeForLooseMatch(
    [
      typeof props.name === "string" ? props.name : "",
      typeof props["BusStopName"] === "string" ? props["BusStopName"] : "",
      typeof props.description === "string" ? props.description : "",
      Array.isArray(props.tags) ? props.tags.join(" ") : "",
    ].join(" "),
  );
  return queries.some((q) => {
    const normQ = normalizeForLooseMatch(q);
    return (
      normQ.length > 0 &&
      normQ
        .split(/\s+/)
        .every((token) => token.length === 0 || ownText.includes(token))
    );
  });
}

function compareMergedSearchResults(
  a: MapSearchResult,
  b: MapSearchResult,
): number {
  if (b.score !== a.score) return b.score - a.score;
  if (a.distanceM !== undefined && b.distanceM !== undefined) {
    if (a.distanceM !== b.distanceM) return a.distanceM - b.distanceM;
  } else if (a.distanceM !== undefined) {
    return -1;
  } else if (b.distanceM !== undefined) {
    return 1;
  }
  const nameA = extractFeatureDisplayName(a.feature) || a.layerName;
  const nameB = extractFeatureDisplayName(b.feature) || b.layerName;
  return nameA.localeCompare(nameB, "ja");
}

function filterPlaceSearchLayers(
  layers: readonly MapLayerSource[],
): MapLayerSource[] {
  const result: MapLayerSource[] = [];
  for (const layer of layers) {
    if (
      /^entrances?_/i.test(layer.entry.id) ||
      layer.entry.category === "road"
    ) {
      continue;
    }
    const features = layer.collection.features.filter((feature) =>
      isSearchablePlaceFeature(layer.entry.id, feature),
    );
    result.push(
      features.length === layer.collection.features.length
        ? layer
        : { ...layer, collection: { ...layer.collection, features } },
    );
  }
  return result;
}

function resolveSearchInputOptions(
  referenceOrOptions: GeoPosition | NavigatorPlaceSearchOptions | undefined,
): {
  readonly referencePoint: GeoPosition | undefined;
  readonly maxItems: number;
} {
  const isOpts = isPlaceSearchOptions(referenceOrOptions);
  const referencePoint = isOpts
    ? referenceOrOptions.referencePoint
    : referenceOrOptions;
  const rawLimit = isOpts
    ? (referenceOrOptions.limit ?? DEFAULT_SEARCH_RESULT_LIMIT)
    : DEFAULT_SEARCH_RESULT_LIMIT;
  const maxItems =
    Number.isFinite(rawLimit) && rawLimit > 0 ? Math.floor(rawLimit) : 0;
  return { referencePoint, maxItems };
}

function shouldAcceptPlaceSearchItem(
  item: MapSearchResult,
  spec: SearchCategoryChipSpec | null,
  isBusRelatedQuery: boolean,
  queries: readonly string[],
): boolean {
  if (
    !isBusRelatedQuery &&
    item.category === "bus-stop" &&
    !matchesBusStopOwnIdentity(item, queries)
  ) {
    return false;
  }
  return !spec || matchesCategoryChipSpec(item, spec);
}

/** 検索クエリとカテゴリチップを用いて全レイヤー横断検索を実行する */
export function runNavigatorPlaceSearch(
  layers: readonly MapLayerSource[],
  query: string,
  activeChipId: SearchCategoryChipId | null,
  referenceOrOptions?: GeoPosition | NavigatorPlaceSearchOptions,
): MapSearchResult[] {
  const { referencePoint, maxItems } =
    resolveSearchInputOptions(referenceOrOptions);
  const trimmed = query.trim();
  const spec = activeChipId ? SEARCH_CATEGORY_SPECS[activeChipId] : null;
  if (trimmed.length === 0 && !spec) {
    return [];
  }

  const searchableLayers = filterPlaceSearchLayers(layers);
  const categories = spec
    ? [
        ...new Set<MapLayerCategory>([
          ...spec.alwaysIncludeCategories,
          ...(spec.keywordMatchCategories ?? []),
        ]),
      ]
    : [];
  const queries = expandSearchQueries(trimmed);
  const isBusRelatedQuery =
    trimmed.length === 0 ||
    activeChipId === "bus-transit" ||
    BUS_ROUTE_QUERY_PATTERN.test(trimmed);

  const mergedByFeature = new Map<MapFeature, MapSearchResult>();
  for (const candidateQuery of queries) {
    const batch = searchMapFeatures(searchableLayers, {
      query: candidateQuery,
      ...(categories.length > 0 ? { categories } : {}),
      ...(referencePoint ? { referencePoint } : {}),
    });
    for (const item of batch) {
      if (
        !shouldAcceptPlaceSearchItem(item, spec, isBusRelatedQuery, queries)
      ) {
        continue;
      }
      const existing = mergedByFeature.get(item.feature);
      if (!existing || item.score > existing.score) {
        mergedByFeature.set(item.feature, item);
      }
    }
  }

  const sorted = [...mergedByFeature.values()].sort(compareMergedSearchResults);
  return maxItems > 0 ? sorted.slice(0, maxItems) : sorted;
}

/**
 * 検索結果から地図ピン強調表示向けの上位結果を抽出する
 *
 * バス路線・停留所チップ時はポリラインより停留所ポイントを優先して強調表示する。
 *
 * @param results 検索結果配列
 * @param activeChipId アクティブなカテゴリチップ ID（省略可）
 * @param limit 強調表示上限件数（既定 `DEFAULT_HIGHLIGHT_LIMIT`）
 * @returns `MapCanvas` の `highlightedFeatures` へ渡す配列
 */
export function selectHighlightedSearchResults(
  results: readonly MapSearchResult[],
  activeChipId: SearchCategoryChipId | null,
  limit: number = DEFAULT_HIGHLIGHT_LIMIT,
): MapSearchResult[] {
  if (results.length === 0) return [];
  const filtered =
    activeChipId === "bus-transit"
      ? results.filter((item) => item.category === "bus-stop")
      : results;
  const target = filtered.length > 0 ? filtered : results;
  return target.slice(0, limit);
}

/**
 * 検索結果リスト描画用の重複しないキー文字列を生成する
 *
 * 同一レイヤー内に同名フィーチャや重複 ID・ID 欠損が存在しても衝突しないよう、 配列インデックスを末尾へ付与して一意性を保証する。
 *
 * @param item 検索結果項目
 * @param title 表示タイトル文字列
 * @param index 結果配列内の 0 始まりインデックス
 * @returns `{#each}` キーとして安全な一意文字列
 */
export function buildSearchResultKey(
  item: MapSearchResult,
  title: string,
  index: number,
): string {
  return `${item.layerId}-${String(item.feature.id ?? title)}-${index}`;
}

function matchesCategoryChipSpec(
  item: MapSearchResult,
  spec: SearchCategoryChipSpec,
): boolean {
  const searchable = buildSearchableText(item);
  if (spec.excludePattern && spec.excludePattern.test(searchable)) {
    return false;
  }
  if (spec.alwaysIncludeCategories.includes(item.category)) {
    return true;
  }
  if (
    spec.keywordMatchCategories?.includes(item.category) &&
    spec.keywordPattern
  ) {
    return spec.keywordPattern.test(searchable);
  }
  return false;
}

function buildSearchableText(item: MapSearchResult): string {
  const props = item.feature.properties;
  const storeName = props["StoreName"];
  const spotName = props["SpotName"];
  const busStopName = props["BusStopName"];
  const routeName = props["RouteName"];
  const parts = [
    item.layerId,
    item.layerName,
    typeof props.name === "string" ? props.name : "",
    typeof props.description === "string" ? props.description : "",
    typeof storeName === "string" ? storeName : "",
    typeof spotName === "string" ? spotName : "",
    typeof busStopName === "string" ? busStopName : "",
    typeof routeName === "string" ? routeName : "",
    Array.isArray(props.tags) ? props.tags.join(" ") : "",
  ];
  return parts.join(" ");
}
