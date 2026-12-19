/** GeoJSON・レイヤーカテゴリ・背景タイル・配信ソースの型定義 */

/** CRS84 座標ペア [経度(lon), 緯度(lat)] */
export type LngLat = readonly [number, number];

/** GeoJSON Point ジオメトリ */
export interface GeoPoint {
  type: "Point";
  coordinates: LngLat;
}

/** GeoJSON LineString ジオメトリ */
export interface GeoLineString {
  type: "LineString";
  coordinates: LngLat[];
}

/** GeoJSON MultiLineString ジオメトリ */
export interface GeoMultiLineString {
  type: "MultiLineString";
  coordinates: LngLat[][];
}

/** GeoJSON Polygon ジオメトリ */
export interface GeoPolygon {
  type: "Polygon";
  coordinates: LngLat[][];
}

/** 対応する GeoJSON ジオメトリ共用体 */
export type SupportedGeometry =
  GeoPoint | GeoLineString | GeoMultiLineString | GeoPolygon;

/** 検証済み GeoJSON 地物 */
export interface MapFeature {
  id: string;
  geometry: SupportedGeometry;
  properties: Record<string, string | number | boolean | null>;
  label: string;
}

/** レイヤーカテゴリ識別子 */
export type LayerCategoryId =
  "bus-route" | "bus-stop" | "public" | "tourism" | "shop";

/** カテゴリごとの宣言的表示仕様 */
export interface LayerCategorySpec {
  id: LayerCategoryId;
  label: string;
  icon: string;
  color: string;
  defaultVisible: boolean;
  sortOrder: number;
}

/** 読込済みレイヤー情報 */
export interface MapLayer {
  id: string;
  fileName: string;
  label: string;
  category: LayerCategoryId;
  color: string;
  visible: boolean;
  features: MapFeature[];
  source: "manifest" | "local-upload";
}

/** 緯度経度バウンディングボックス */
export interface GeoBounds {
  minLon: number;
  maxLon: number;
  minLat: number;
  maxLat: number;
}

/** XYZ タイル背景設定 */
export interface XyzTileLayerConfig {
  kind: "xyz";
  name: string;
  urlTemplate: string;
  minZoom?: number;
  maxZoom?: number;
  opacity?: number;
}

/** 単一オルソ画像背景設定 */
export interface ImageOverlayTileConfig {
  kind: "image";
  name: string;
  url: string;
  bounds: GeoBounds;
  opacity?: number;
}

/** 背景タイル設定（XYZ タイルまたは単一オルソ画像） */
export type TileLayerConfig = XyzTileLayerConfig | ImageOverlayTileConfig;

/** マップデータ配信ソース設定（ローカル / 将来のクラウド配信切替対応） */
export interface MapSourceConfig {
  kind: "local" | "remote";
  label: string;
  manifestUrl: string;
  layersBaseUrl: string;
}

/** local-map/manifest.json のエントリ */
export interface ManifestLayerEntry {
  fileName: string;
  size: number;
  featureCount: number;
  updatedAt: string;
}

/** local-map/manifest.json 全体構造 */
export interface LocalMapManifest {
  generatedAt: string;
  sourceDir: string;
  totalLayers: number;
  layers: ManifestLayerEntry[];
  tiles: TileLayerConfig | null;
}

/** 選択中地物の参照情報 */
export interface SelectedFeatureRef {
  layerId: string;
  layerLabel: string;
  category: LayerCategoryId;
  feature: MapFeature;
}
