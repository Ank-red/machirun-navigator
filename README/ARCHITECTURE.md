# ARCHITECTURE — machirun-navigator

> 本ドキュメントは `ank-architecture` により自動生成されます。手動追記は `<!-- manual:start -->` 〜 `<!-- manual:end -->` 内に記載してください。

## 1. 戦区サマリー & レイヤー別モジュール一覧

- 解析対象モジュール数: **8**
- 総行数: **1,188** 行
- 800 行超ファイル数: **0**
- doc 未記載の公開要素数: **0**

| レイヤー     | ファイル                              | 行数 | 要約                                                                                                                            |
| :----------- | :------------------------------------ | ---: | :------------------------------------------------------------------------------------------------------------------------------ |
| `scripts`    | `scripts/syncLocalMap.ts`             |  177 | ローカルの GeoJSON レイヤーおよび任意タイル設定を public/local-map/ へ安全に同期して manifest.json を生成する開発補助スクリプト |
| `src`        | `src/app.d.ts`                        |    8 | アプリ共通のグローバル型参照定義（Svelte / Vite / @ankred/toolkit-dev env / BeerCSS）                                           |
| `src/core`   | `src/core/geoProjection.ts`           |  250 | CRS84 経緯度とキャンバス座標の相互変換・境界計算・ズーム/パン・ヒットテスト                                                     |
| `src/core`   | `src/core/layerCatalog.ts`            |  311 | レイヤーカテゴリ定義・ファイル名自動分類・プロトタイプ汚染防御付き GeoJSON 安全パーサ                                           |
| `src/core`   | `src/core/types.ts`                   |  130 | GeoJSON・レイヤーカテゴリ・背景タイル・配信ソースの型定義                                                                       |
| `src`        | `src/main.ts`                         |   17 | Machirun Navigator のエントリポイント（BeerCSS 読込・テーマ初期化・App マウント）                                               |
| `src/states` | `src/states/navigatorState.svelte.ts` |  282 | マップレイヤー状態・検索・選択地物・背景タイル・テーマ制御の一元管理                                                            |
| `root`       | `vite.config.ts`                      |   13 | —                                                                                                                               |

## 2. モジュール依存関係図

ローカル import 解析に基づくモジュール依存グラフです。

```mermaid
flowchart LR
  n_scripts_syncLocalMap_ts["scripts/syncLocalMap.ts"]
  n_src_app_d_ts["src/app.d.ts"]
  n_src_core_geoProjection_ts["src/core/geoProjection.ts"]
  n_src_core_layerCatalog_ts["src/core/layerCatalog.ts"]
  n_src_core_types_ts["src/core/types.ts"]
  n_src_main_ts["src/main.ts"]
  n_src_states_navigatorState_svelte_ts["src/states/navigatorState.svelte.ts"]
  n_vite_config_ts["vite.config.ts"]
  n_src_core_geoProjection_ts --> n_src_core_types_ts
  n_src_core_layerCatalog_ts --> n_src_core_types_ts
  n_src_main_ts --> n_src_states_navigatorState_svelte_ts
  n_src_states_navigatorState_svelte_ts --> n_src_core_layerCatalog_ts
  n_src_states_navigatorState_svelte_ts --> n_src_core_types_ts
```

## 3. 公開型・Discriminated Union・Rust 型カタログ

| 種別                  | 型名                     | ファイル                    | 説明                                                                |
| :-------------------- | :----------------------- | :-------------------------- | :------------------------------------------------------------------ |
| `interface`           | `ScreenPoint`            | `src/core/geoProjection.ts` | キャンバス上の 2D 座標                                              |
| `interface`           | `MapCamera`              | `src/core/geoProjection.ts` | マップ表示カメラ状態（中心経緯度と緯度1度あたりピクセル尺度）       |
| `type`                | `LngLat`                 | `src/core/types.ts`         | CRS84 座標ペア [経度(lon), 緯度(lat)]                               |
| `interface`           | `GeoPoint`               | `src/core/types.ts`         | GeoJSON Point ジオメトリ                                            |
| `interface`           | `GeoLineString`          | `src/core/types.ts`         | GeoJSON LineString ジオメトリ                                       |
| `interface`           | `GeoMultiLineString`     | `src/core/types.ts`         | GeoJSON MultiLineString ジオメトリ                                  |
| `interface`           | `GeoPolygon`             | `src/core/types.ts`         | GeoJSON Polygon ジオメトリ                                          |
| `type`                | `SupportedGeometry`      | `src/core/types.ts`         | 対応する GeoJSON ジオメトリ共用体                                   |
| `interface`           | `MapFeature`             | `src/core/types.ts`         | 検証済み GeoJSON 地物                                               |
| `type`                | `LayerCategoryId`        | `src/core/types.ts`         | レイヤーカテゴリ識別子                                              |
| `interface`           | `LayerCategorySpec`      | `src/core/types.ts`         | カテゴリごとの宣言的表示仕様                                        |
| `interface`           | `MapLayer`               | `src/core/types.ts`         | 読込済みレイヤー情報                                                |
| `interface`           | `GeoBounds`              | `src/core/types.ts`         | 緯度経度バウンディングボックス                                      |
| `interface`           | `XyzTileLayerConfig`     | `src/core/types.ts`         | XYZ タイル背景設定                                                  |
| `interface`           | `ImageOverlayTileConfig` | `src/core/types.ts`         | 単一オルソ画像背景設定                                              |
| `discriminated-union` | `TileLayerConfig`        | `src/core/types.ts`         | 背景タイル設定（XYZ タイルまたは単一オルソ画像）                    |
| `interface`           | `MapSourceConfig`        | `src/core/types.ts`         | マップデータ配信ソース設定（ローカル / 将来のクラウド配信切替対応） |
| `interface`           | `ManifestLayerEntry`     | `src/core/types.ts`         | local-map/manifest.json のエントリ                                  |
| `interface`           | `LocalMapManifest`       | `src/core/types.ts`         | local-map/manifest.json 全体構造                                    |
| `interface`           | `SelectedFeatureRef`     | `src/core/types.ts`         | 選択中地物の参照情報                                                |

## 4. 公開関数・Tauri コマンド仕様一覧

| 種別       | シグネチャ                                                                                                                   | ファイル                              | 説明                                                                        |
| :--------- | :--------------------------------------------------------------------------------------------------------------------------- | :------------------------------------ | :-------------------------------------------------------------------------- |
| `function` | `export function forEachFeatureCoord( feature: MapFeature, cb: (coord: LngLat) => void, ): void`                             | `src/core/geoProjection.ts`           | 地物の全座標を走査してコールバックへ渡す                                    |
| `function` | `export function computeLayersBounds(layers: readonly MapLayer[]): GeoBounds`                                                | `src/core/geoProjection.ts`           | 指定レイヤー群を包含するバウンディングボックスを算出する                    |
| `function` | `export function fitBoundsToCamera( bounds: GeoBounds, width: number, height: number, paddingPx = 40,`                       | `src/core/geoProjection.ts`           | バウンディングボックスが画面内に収まるカメラ状態を算出する                  |
| `function` | `export function projectToScreen( coord: LngLat, camera: MapCamera, width: number, height: number,`                          | `src/core/geoProjection.ts`           | 経緯度からキャンバス平面座標へ投影する                                      |
| `function` | `export function unprojectFromScreen( point: ScreenPoint, camera: MapCamera, width: number, height: number,`                 | `src/core/geoProjection.ts`           | キャンバス平面座標から経緯度へ逆投影する                                    |
| `function` | `export function zoomCameraAt( camera: MapCamera, anchor: ScreenPoint, factor: number, width: number,`                       | `src/core/geoProjection.ts`           | 画面上の指定ピクセルを基準にズームする                                      |
| `function` | `export function panCameraBy( camera: MapCamera, dx: number, dy: number, ): MapCamera`                                       | `src/core/geoProjection.ts`           | 画面ピクセル移動量でカメラをパンする                                        |
| `function` | `export function hitTestFeatures( point: ScreenPoint, layers: readonly MapLayer[], camera: MapCamera, width: number,`        | `src/core/geoProjection.ts`           | クリック座標に最も近い可視地物をヒットテストで返す（Point 優先）            |
| `function` | `export function classifyLayerFileName(fileName: string): LayerCategoryId`                                                   | `src/core/layerCatalog.ts`            | ファイル名からカテゴリを自動判定する                                        |
| `function` | `export function formatLayerLabel(fileName: string): string`                                                                 | `src/core/layerCatalog.ts`            | ファイル名から表示用日本語ラベルを生成する                                  |
| `function` | `export function pickLayerColor( category: LayerCategoryId, indexInCategory: number, ): string`                              | `src/core/layerCatalog.ts`            | カテゴリとインデックスに応じた描画色を返す                                  |
| `function` | `export function parseGeoJsonText( rawJson: string, layerId: string, fallbackLabel = "名称未設定", ): MapFeature[]`          | `src/core/layerCatalog.ts`            | 生 JSON 文字列をプロトタイプ汚染防御付きで安全に GeoJSON 地物配列へ変換する |
| `function` | `export function extractFeaturesFromObject( parsed: unknown, layerId: string, fallbackLabel = "名称未設定", ): MapFeature[]` | `src/core/layerCatalog.ts`            | 既にパース済みの GeoJSON オブジェクトから有効な地物だけを抽出する           |
| `function` | `export function listOrderedCategorySpecs(): LayerCategorySpec[]`                                                            | `src/core/layerCatalog.ts`            | 全カテゴリの表示順リストを返す                                              |
| `function` | `export function initializeNavigatorTheme(): void`                                                                           | `src/states/navigatorState.svelte.ts` | テーマを初期化し、システム配色変更に追従する                                |
| `function` | `export function cycleNavigatorTheme(): void`                                                                                | `src/states/navigatorState.svelte.ts` | テーマモードを切り替える（light → dark → system）                           |
| `function` | `export function getNavigatorThemeIcon(): string`                                                                            | `src/states/navigatorState.svelte.ts` | 現在のテーマアイコン名                                                      |
| `function` | `export function getNavigatorThemeLabel(): string`                                                                           | `src/states/navigatorState.svelte.ts` | 現在のテーマ表示ラベル                                                      |
| `function` | `export async function loadManifestLayers( source: MapSourceConfig = navState.source, ): Promise<void>`                      | `src/states/navigatorState.svelte.ts` | manifest.json からローカル／リモートレイヤー群を読み込む                    |
| `function` | `export function setCategoryVisible( category: LayerCategoryId, visible: boolean, ): void`                                   | `src/states/navigatorState.svelte.ts` | カテゴリ全体の表示状態を切り替える                                          |
| `function` | `export function toggleLayerVisible(layerId: string): void`                                                                  | `src/states/navigatorState.svelte.ts` | 単一レイヤーの表示状態を反転する                                            |
| `function` | `export function requestFitToLayers(): void`                                                                                 | `src/states/navigatorState.svelte.ts` | 全体表示フィットをリクエストする                                            |
| `function` | `export async function addLocalGeoJsonFiles(files: FileList): Promise<number>`                                               | `src/states/navigatorState.svelte.ts` | ブラウザ選択のローカル GeoJSON ファイルを追加読込する                       |
| `function` | `export function setLocalOverlayImage(file: File, bounds: GeoBounds): void`                                                  | `src/states/navigatorState.svelte.ts` | ブラウザ選択のローカル画像を背景オルソタイルとして設定する                  |
| `function` | `export function setXyzTileTemplate(urlTemplate: string): void`                                                              | `src/states/navigatorState.svelte.ts` | XYZ タイルテンプレート URL を背景に設定する                                 |
| `function` | `export function getFilteredSearchHits(limit = 30): SelectedFeatureRef[]`                                                    | `src/states/navigatorState.svelte.ts` | 検索クエリに一致する地物候補を返す                                          |

## 5. 品質メトリクス

### 800 行超ファイル警告

- なし（全モジュールが 800 行以下です）

### doc 未記載の公開要素

- なし（全公開要素に doc コメントが記載されています）

<!-- manual:start -->
<!-- ここにリポジトリ固有の設計メモや運用図を追記できます（再生成時に保持されます） -->
<!-- manual:end -->
