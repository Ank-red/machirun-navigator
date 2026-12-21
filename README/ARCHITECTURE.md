# ARCHITECTURE — machirun-navigator

> 本ドキュメントは `ank-architecture` により自動生成されます。手動追記は `<!-- manual:start -->` 〜 `<!-- manual:end -->` 内に記載してください。

## 1. 戦区サマリー & レイヤー別モジュール一覧

- 解析対象モジュール数: **42**
- 総行数: **5,229** 行
- 800 行超ファイル数: **0**
- doc 未記載の公開要素数: **2**

| レイヤー        | ファイル                                | 行数 | 要約                                                                                                                      |
| :-------------- | :-------------------------------------- | ---: | :------------------------------------------------------------------------------------------------------------------------ |
| `dist-site`     | `dist-site/assets/index.CthwZPMO.js`    |   29 | —                                                                                                                         |
| `scripts`       | `scripts/bundleDownloadSite.ts`         |   56 | 配布サイトビルド出力 dist-site/ を dist/download/ へクリーンコピーし不要データの混入を防ぐ補助スクリプト                  |
| `scripts`       | `scripts/syncLocalMap.ts`               |  192 | ローカルの GeoJSON レイヤーおよび任意タイル設定を public/local-map/ へ安全に同期し MapManifestV2 を生成する補助スクリプト |
| `scripts`       | `scripts/viteReadmeAssets.ts`           |  174 | Vite ビルド時に README 内ローカル画像パスおよび相対リンクを解決する補助                                                   |
| `site`          | `site/site.ts`                          |   15 | 公式ダウンロード＆使い方ガイドページのマウントエントリ                                                                    |
| `src`           | `src/app.d.ts`                          |   28 | アプリ共通のグローバル型参照定義（Svelte / Vite / @ankred/toolkit-dev env / BeerCSS）                                     |
| `src/core`      | `src/core/changelog.ts`                 |  175 | コミット履歴のバージョン・カテゴリ別整形ヘルパー                                                                          |
| `src/core`      | `src/core/cloudConfig.ts`               |   15 | クラウド地図カタログおよびテレメトリ API の接続先定数                                                                     |
| `src/core`      | `src/core/layerCatalog.ts`              |  172 | レガシーレイヤーファイル名の分類・日本語ラベル解決アダプタ（normalizeMapManifest 接続用）                                 |
| `src/core`      | `src/core/localMapBridge.ts`            |   72 | Tauri 専用ローカル地図フォルダ選択・安全読込ブリッジ                                                                      |
| `src/core`      | `src/core/mapSources.ts`                |  233 | 配信ソース解決・マニフェスト互換正規化・地理／ワールド境界変換モジュール                                                  |
| `src/core`      | `src/core/oscBridge.ts`                 |   48 | Tauri 専用ループバック限定 OSC 位置受信ブリッジ                                                                           |
| `src/core`      | `src/core/platform.ts`                  |   54 | 実行環境判定および安全な localStorage 永続化ヘルパー                                                                      |
| `src/core`      | `src/core/routingAdapter.ts`            |  149 | 道路グラフ構築・経路探索・地物候補カタログ連携アダプタ                                                                    |
| `src/core`      | `src/core/siteReleases.ts`              |  396 | 公式配布ページ・自動アップデータ共通の GitHub Releases 検証・SemVer 解析                                                  |
| `src/core`      | `src/core/telemetryService.ts`          |   97 | オプトイン式 E2EE 移動ログ収集・封筒書き出し／送信サービス（既定 Fail-Closed）                                            |
| `src/core`      | `src/core/types.ts`                     |  145 | アプリ固有の補助型定義（地図・経路・テレメトリ基盤型は @ankred/toolkit-machirun を利用）                                  |
| `src/core`      | `src/core/updater.ts`                   |  397 | デスクトップアプリ専用ソフトウェア自動アップデートサービス                                                                |
| `src`           | `src/main.ts`                           |   23 | Machirun Navigator のエントリポイント（BeerCSS 読込・テーマ初期化・Web 限定 PWA 登録・App マウント）                      |
| `src/states`    | `src/states/desktopState.svelte.ts`     |  246 | デスクトップ（Tauri）専用状態管理：OSC 受信・クラウド匿名移動ログ送信・自動アップデート                                   |
| `src/states`    | `src/states/infoState.svelte.ts`        |  142 | ソフトウェア情報・ガイド・変更履歴・更新確認状態（Tauri 更新確認は IS_TAURI のみ）                                        |
| `src/states`    | `src/states/navigatorState.svelte.ts`   |  329 | クラウド地図・レイヤー・経路探索・テーマ状態の一元管理                                                                    |
| `src/states`    | `src/states/siteReleaseState.svelte.ts` |  124 | 独立公式ダウンロード＆使い方ガイドページの状態管理                                                                        |
| `src-tauri`     | `src-tauri/build.rs`                    |    5 | Tauri v2 ビルドスクリプト                                                                                                 |
| `src-tauri/src` | `src-tauri/src/commands/local_map.rs`   |   50 | ローカル地図フォルダ選択・安全読込の Tauri コマンド窓口。                                                                 |
| `src-tauri/src` | `src-tauri/src/commands/mod.rs`         |    7 | フロントエンドから呼び出す Tauri コマンド窓口群。                                                                         |
| `src-tauri/src` | `src-tauri/src/commands/osc.rs`         |   53 | ループバック限定 OSC 受信の Tauri コマンド窓口。                                                                          |
| `src-tauri/src` | `src-tauri/src/commands/telemetry.rs`   |   24 | オプトイン式移動ログ封筒の保存・HTTPS 送信 Tauri コマンド窓口。                                                           |
| `src-tauri/src` | `src-tauri/src/commands/updater.rs`     |   24 | 自動アップデート確認・適用の Tauri コマンド窓口。                                                                         |
| `src-tauri/src` | `src-tauri/src/error.rs`                |   69 | アプリ共通のエラー型。                                                                                                    |
| `src-tauri/src` | `src-tauri/src/lib.rs`                  |   53 | Machirun Navigator のネイティブバックエンド。                                                                             |
| `src-tauri/src` | `src-tauri/src/main.rs`                 |    7 | デスクトップアプリ実行バイナリのエントリポイント                                                                          |
| `src-tauri/src` | `src-tauri/src/models/local_map.rs`     |   40 | ローカル地図フォルダ読込の入出力データ構造。                                                                              |
| `src-tauri/src` | `src-tauri/src/models/mod.rs`           |    5 | フロントエンドとやり取りするデータ構造。                                                                                  |
| `src-tauri/src` | `src-tauri/src/models/osc.rs`           |   74 | OSC 位置受信の設定・座標・ステータス型定義。                                                                              |
| `src-tauri/src` | `src-tauri/src/services/local_map.rs`   |  375 | ローカル地図フォルダの安全読込サービス。                                                                                  |
| `src-tauri/src` | `src-tauri/src/services/mod.rs`         |   12 | 機能ごとの実処理サービス群。                                                                                              |
| `src-tauri/src` | `src-tauri/src/services/osc.rs`         |  414 | ローカルループバック限定の VRChat OSC 座標受信サービス。                                                                  |
| `src-tauri/src` | `src-tauri/src/services/telemetry.rs`   |  218 | オプトイン式 E2EE 移動ログ封筒の書き出し／HTTPS Drop Box 送信サービス。                                                   |
| `src-tauri/src` | `src-tauri/src/services/updater.rs`     |  280 | ソフトウェア自動更新（tauri-plugin-updater）サービス。                                                                    |
| `root`          | `vite.config.ts`                        |  113 | Vite ビルド設定（デスクトップアプリ／Web PWA 共通）                                                                       |
| `root`          | `vite.site.config.ts`                   |   95 | 公式ダウンロード＆使い方ページ向け Vite ビルド設定                                                                        |

## 2. モジュール依存関係図

モジュール数が 30 件を超えているため、レイヤー単位に集約して表示しています。

```mermaid
flowchart LR
  n_dist_site["dist-site (1)"]
  n_root["root (2)"]
  n_scripts["scripts (3)"]
  n_site["site (1)"]
  n_src["src (2)"]
  n_src_tauri["src-tauri (1)"]
  n_src_tauri_src["src-tauri/src (16)"]
  n_src_core["src/core (12)"]
  n_src_states["src/states (4)"]
  n_root --> n_scripts
  n_scripts --> n_src_core
  n_src --> n_src_core
  n_src --> n_src_states
  n_src_states --> n_src_core
```

## 3. 公開型・Discriminated Union・Rust 型カタログ

| 種別                  | 型名                      | ファイル                                | 説明                                                                       |
| :-------------------- | :------------------------ | :-------------------------------------- | :------------------------------------------------------------------------- |
| `interface`           | `CommitItem`              | `src/core/changelog.ts`                 | 整形後のコミット表示アイテム                                               |
| `interface`           | `CategoryGroup`           | `src/core/changelog.ts`                 | カテゴリごとに分類されたコミットグループ                                   |
| `interface`           | `ReleaseSection`          | `src/core/changelog.ts`                 | リリースバージョン単位のセクション                                         |
| `interface`           | `LocalMapManifestPayload` | `src/core/localMapBridge.ts`            | ローカル地図フォルダ内マニフェスト読込結果                                 |
| `interface`           | `LocalMapTextPayload`     | `src/core/localMapBridge.ts`            | ローカル地図フォルダ内テキスト読込結果                                     |
| `interface`           | `LocalMapImagePayload`    | `src/core/localMapBridge.ts`            | ローカル地図フォルダ内画像読込結果                                         |
| `type`                | `InstallerPlatform`       | `src/core/siteReleases.ts`              | 配布インストーラのプラットフォーム種別                                     |
| `interface`           | `SiteReleaseAsset`        | `src/core/siteReleases.ts`              | 検証済みインストーラアセット情報                                           |
| `interface`           | `SiteReleaseEntry`        | `src/core/siteReleases.ts`              | 検証・整形済みリリース情報                                                 |
| `interface`           | `ParsedSiteReleases`      | `src/core/siteReleases.ts`              | GitHub Releases API 解析結果                                               |
| `interface`           | `SiteReleaseFetchResult`  | `src/core/siteReleases.ts`              | リリース取得結果                                                           |
| `interface`           | `ParsedSemver`            | `src/core/siteReleases.ts`              | パース済み SemVer 構造体                                                   |
| `discriminated-union` | `MapSourceKind`           | `src/core/types.ts`                     | 地図データソース種別                                                       |
| `interface`           | `MapSourceProfile`        | `src/core/types.ts`                     | 地図配信ソース設定                                                         |
| `interface`           | `OrthoBoundsSnapshot`     | `src/core/types.ts`                     | オルソ画像背景の地理・ワールド境界スナップショット                         |
| `interface`           | `RouteEndpointCatalog`    | `src/core/types.ts`                     | 経路探索用エンドポイント候補一覧とワールド座標対応表                       |
| `interface`           | `LoadedMapDataset`        | `src/core/types.ts`                     | 地図レイヤー読み込み結果                                                   |
| `interface`           | `OscConfig`               | `src/core/types.ts`                     | OSC 受信設定                                                               |
| `interface`           | `OscPose`                 | `src/core/types.ts`                     | VRChat /usercamera/Pose 座標・姿勢                                         |
| `interface`           | `OscPoseEvent`            | `src/core/types.ts`                     | OSC 座標受信イベント                                                       |
| `interface`           | `OscStatus`               | `src/core/types.ts`                     | OSC 受信ステータス                                                         |
| `interface`           | `CommitEntry`             | `src/core/types.ts`                     | ビルド時注入される単一コミット情報                                         |
| `type`                | `UpdateChannel`           | `src/core/types.ts`                     | アップデート確認チャンネル種別                                             |
| `type`                | `UpdateScope`             | `src/core/types.ts`                     | アップデート適用スコープ種別                                               |
| `interface`           | `AvailableUpdateInfo`     | `src/core/types.ts`                     | 検出済みアップデート情報                                                   |
| `interface`           | `UpdateCheckSummary`      | `src/core/types.ts`                     | 同一メジャー優先更新・大型アップデート確認サマリ                           |
| `interface`           | `UpdateProgressEvent`     | `src/core/types.ts`                     | ダウンロード進捗イベント                                                   |
| `interface`           | `LicenseAttribution`      | `src/core/types.ts`                     | サードパーティライセンス帰属表示エントリ                                   |
| `interface`           | `SelectedUpdateEndpoints` | `src/core/updater.ts`                   | GitHub Releases から抽出した同一メジャー／メジャー引き上げ別エンドポイント |
| `type`                | `SiteSection`             | `src/states/siteReleaseState.svelte.ts` | 公式サイトのセクションタブ種別                                             |
| `pub struct`          | `LocalMapManifestResult`  | `src-tauri/src/models/local_map.rs`     | ローカル地図フォルダ内の manifest.json 読込結果                            |
| `pub struct`          | `LocalMapTextAsset`       | `src-tauri/src/models/local_map.rs`     | ローカル地図フォルダ内の単一テキスト（GeoJSON / JSON）読込結果             |
| `pub struct`          | `LocalMapImageAsset`      | `src-tauri/src/models/local_map.rs`     | ローカル地図フォルダ内の単一画像読込結果                                   |
| `pub struct`          | `OscConfig`               | `src-tauri/src/models/osc.rs`           | OSC 受信設定                                                               |
| `pub struct`          | `Pose`                    | `src-tauri/src/models/osc.rs`           | VRChat /usercamera/Pose から抽出された座標・姿勢                           |
| `pub struct`          | `OscPoseEvent`            | `src-tauri/src/models/osc.rs`           | フロントエンドへ送出する OSC 座標受信イベント                              |
| `pub struct`          | `OscStatus`               | `src-tauri/src/models/osc.rs`           | OSC 受信サービスの現在ステータス                                           |
| `pub struct`          | `OscRunning`              | `src-tauri/src/services/osc.rs`         | 稼働中の OSC 受信タスクハンドル                                            |
| `pub struct`          | `OscState`                | `src-tauri/src/services/osc.rs`         | 共有 OSC 状態コンテナ                                                      |
| `pub struct`          | `OscService`              | `src-tauri/src/services/osc.rs`         | VRChat からの OSC 座標受信および設定状態を管理するサービス                 |
| `pub struct`          | `UpdateCheckInfo`         | `src-tauri/src/services/updater.rs`     | 自動更新チェックの結果情報                                                 |
| `pub struct`          | `UpdateProgressEvent`     | `src-tauri/src/services/updater.rs`     | 自動更新ダウンロード進捗イベントのペイロード                               |
| `pub struct`          | `UpdateInstallResult`     | `src-tauri/src/services/updater.rs`     | 自動更新インストール実行後のクライアント側制御情報                         |

## 4. 公開関数・Tauri コマンド仕様一覧

| 種別       | シグネチャ                                                                                                                                                                           | ファイル                              | 説明                                                                                          |
| :--------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------ | :-------------------------------------------------------------------------------------------- |
| `function` | `export function rewriteReadmeHtmlLinks( html: string, repositoryUrl: string, branch: string = "prime", ): string`                                                                   | `scripts/viteReadmeAssets.ts`         | README 変換済み HTML 内の相対ドキュメントリンクを GitHub 上の絶対 URL へ書き換える            |
| `function` | `export function readmeAssetsPlugin(projectRoot: string): Plugin`                                                                                                                    | `scripts/viteReadmeAssets.ts`         | README/img/ 配下の画像を開発・プレビューサーバー配信およびビルド同梱する Vite プラグイン      |
| `function` | `export function parseCommitSubject(subject: string):`                                                                                                                               | `src/core/changelog.ts`               | コミット 1 行メッセージからカテゴリキーと本文を抽出する                                       |
| `function` | `export function groupCommitsByCategory( commits: readonly CommitEntry[], ): CategoryGroup[]`                                                                                        | `src/core/changelog.ts`               | コミット配列をカテゴリルール順にグルーピングする                                              |
| `function` | `export function buildReleaseSections( rawCommits: readonly CommitEntry[], ): ReleaseSection[]`                                                                                      | `src/core/changelog.ts`               | ビルド時注入のフラット変更履歴をバージョン・カテゴリ単位のセクション配列へ整形する            |
| `function` | `export function classifyLayerFileName(fileName: string): MapLayerCategory`                                                                                                          | `src/core/layerCatalog.ts`            | ファイル名またはレイヤー ID から汎用 MapLayerCategory を判定する                              |
| `function` | `export function formatLayerLabel(fileName: string): string`                                                                                                                         | `src/core/layerCatalog.ts`            | ファイル名から表示用日本語ラベルを生成する                                                    |
| `function` | `export function pickLayerColor( category: MapLayerCategory, indexInCategory: number, ): string`                                                                                     | `src/core/layerCatalog.ts`            | カテゴリと連番に応じた描画色を返す                                                            |
| `function` | `export function createLegacyLayerMetaResolver( layersBaseUrl: string = "/local-map/layers/", ): (layerId: string) => Partial<MapLayerManifestEntry>`                                | `src/core/layerCatalog.ts`            | normalizeMapManifest の resolveLegacyLayerMeta コールバックを生成する                         |
| `function` | `export function enrichFeatureCollectionProperties( collection: MapFeatureCollection, layerId: string, fallbackLabel: string, category: MapLayerCategory,`                           | `src/core/layerCatalog.ts`            | 検証済み GeoJSON 地物群に、共通 UI（MapCanvas / MapFeatureSheet）向けの                       |
| `function` | `export async function pickLocalMapFolder(): Promise<string \| null>`                                                                                                                | `src/core/localMapBridge.ts`          | ネイティブフォルダ選択ダイアログで地図フォルダを選択する                                      |
| `function` | `export async function readLocalMapManifest( folderPath: string, ): Promise<LocalMapManifestPayload>`                                                                                | `src/core/localMapBridge.ts`          | 選択フォルダ内の manifest.json を検証読込する                                                 |
| `function` | `export async function readLocalMapText( folderPath: string, relativePath: string, ): Promise<LocalMapTextPayload>`                                                                  | `src/core/localMapBridge.ts`          | 選択フォルダ内の GeoJSON / JSON ファイルを検証読込する                                        |
| `function` | `export async function readLocalMapImage( folderPath: string, relativePath: string, ): Promise<LocalMapImagePayload>`                                                                | `src/core/localMapBridge.ts`          | 選択フォルダ内の背景画像を検証読込する                                                        |
| `function` | `export function adaptLegacyManifestInput( raw: unknown, layersBaseUrl: string, ): unknown`                                                                                          | `src/core/mapSources.ts`              | 既存 v1/旧形式 manifest.json（fileName 配列）を                                               |
| `function` | `export function validateManifestUrl(rawUrl: string): string \| null`                                                                                                                | `src/core/mapSources.ts`              | マニフェスト配信 URL を検証する（https: または同一オリジン / のみ許可）                       |
| `function` | `export function deriveBaseUrlFromManifestUrl(manifestUrl: string): string`                                                                                                          | `src/core/mapSources.ts`              | manifest.json URL から同じディレクトリのベース URL（末尾 /）を導出する                        |
| `function` | `export function buildInitialMapSources( envManifestUrl: string \| undefined, includeTauriFolder: boolean, ): MapSourceProfile[]`                                                    | `src/core/mapSources.ts`              | マニフェスト URL と環境変数 VITE_MAP_MANIFEST_URL から既定ソース一覧を構築する                |
| `function` | `export function createFallbackCoordinateTransform( bounds: GeoBounds, ): WorldCoordinateTransform`                                                                                  | `src/core/mapSources.ts`              | マニフェストに coordinateTransform が無い場合、地理境界中心から簡易変換を生成する             |
| `function` | `export function geoBoundsToWorldBounds( bounds: GeoBounds, transform: WorldCoordinateTransform, ): WorldBounds2D`                                                                   | `src/core/mapSources.ts`              | 地理境界 GeoBounds をワールド平面境界 WorldBounds2D へ変換する                                |
| `function` | `export function worldBoundsToGeoBounds( worldBounds: WorldBounds2D, transform: WorldCoordinateTransform, ): GeoBounds`                                                              | `src/core/mapSources.ts`              | ワールド平面境界 WorldBounds2D を地理境界 GeoBounds へ変換する                                |
| `function` | `export function estimateZoomForBounds( bounds: GeoBounds, widthPx: number = 960, heightPx: number = 640, ): number`                                                                 | `src/core/mapSources.ts`              | 地理境界に収まる初期ズームレベルを簡易算出する                                                |
| `function` | `export function extractRelativeAssetPath(rawUrl: string): string \| null`                                                                                                           | `src/core/mapSources.ts`              | マニフェストの座標 URL が絶対パスか相対パスかを考慮してローカルフォルダ内相対パスへ正規化する |
| `function` | `export function getPrimaryManifestTilePreset( manifest: MapManifestV2, ): NonNullable<MapManifestV2["tiles"]>[number] \| null`                                                      | `src/core/mapSources.ts`              | レイヤー定義から最初に見つかった背景タイル設定を取り出す                                      |
| `function` | `export async function getOscStatus(): Promise<OscStatus \| null>`                                                                                                                   | `src/core/oscBridge.ts`               | 現在の OSC 受信ステータスを取得する（非 Tauri では null）                                     |
| `function` | `export async function startOscListener(config: OscConfig): Promise<OscStatus>`                                                                                                      | `src/core/oscBridge.ts`               | ループバック限定 OSC 受信を開始する                                                           |
| `function` | `export async function stopOscListener(): Promise<OscStatus \| null>`                                                                                                                | `src/core/oscBridge.ts`               | 稼働中の OSC 受信を停止する                                                                   |
| `function` | `export async function subscribeOscPose( onPose: (event: OscPoseEvent) => void, ): Promise<() => void>`                                                                              | `src/core/oscBridge.ts`               | OSC 座標受信イベントの購読を開始し、解除関数を返す                                            |
| `function` | `export function readStorageString(key: string, fallback: string): string;`                                                                                                          | `src/core/platform.ts`                | localStorage から文字列値を安全に読み込む                                                     |
| `function` | `export function readStorageString(key: string): string \| null;`                                                                                                                    | `src/core/platform.ts`                | —                                                                                             |
| `function` | `export function readStorageString( key: string, fallback: string \| null = null, ): string \| null`                                                                                 | `src/core/platform.ts`                | —                                                                                             |
| `function` | `export function writeStorageString(key: string, value: string): void`                                                                                                               | `src/core/platform.ts`                | localStorage へ文字列値を安全に書き込む                                                       |
| `function` | `export function readStorageBoolean(key: string, fallback: boolean): boolean`                                                                                                        | `src/core/platform.ts`                | localStorage から真偽値を安全に読み込む                                                       |
| `function` | `export function writeStorageBoolean(key: string, value: boolean): void`                                                                                                             | `src/core/platform.ts`                | localStorage へ真偽値を安全に書き込む                                                         |
| `function` | `export function buildNavigatorRoadGraph( layers: readonly MapLayerSource[], coordinateTransform: WorldCoordinateTransform, ): RoadGraph`                                            | `src/core/routingAdapter.ts`          | レイヤー群から道路グラフを構築する（road レイヤーが無い場合は bus-route を使用）              |
| `function` | `export function extractRouteEndpointCatalog( layers: readonly MapLayerSource[], coordinateTransform: WorldCoordinateTransform, maxEndpoints: number = 120, ): RouteEndpointCatalog` | `src/core/routingAdapter.ts`          | レイヤー群のポイント地物および代表端点から出発地／目的地候補一覧を作成する                    |
| `function` | `export function resolveHitWorldPoint( hit: MapFeatureHit, coordinateTransform: WorldCoordinateTransform, ): WorldPoint \| null`                                                     | `src/core/routingAdapter.ts`          | 選択された地物ヒットから経路端点用の代表ワールド座標を抽出する                                |
| `function` | `export function findNavigatorRoute( graph: RoadGraph, catalog: RouteEndpointCatalog, startId: string, goalId: string,`                                                              | `src/core/routingAdapter.ts`          | 経路候補カタログまたは道路ノード ID を使って最短経路を探索する                                |
| `function` | `export function validateReleaseDownloadUrl(rawUrl: string): string \| null`                                                                                                         | `src/core/siteReleases.ts`            | ダウンロード URL が https: かつ許可ホストのみを指すことを検証する                             |
| `function` | `export function classifyInstallerAsset( fileName: string, ): InstallerPlatform \| null`                                                                                             | `src/core/siteReleases.ts`            | アセットファイル名から配布インストーラ種別を判定する                                          |
| `function` | `export function parseSemverTag(tag: string): ParsedSemver \| null`                                                                                                                  | `src/core/siteReleases.ts`            | SemVer 2.0 形式タグ文字列をパースする                                                         |
| `function` | `export function compareReleaseSemver( tagA: string, tagB: string, publishedAtA?: string, publishedAtB?: string,`                                                                    | `src/core/siteReleases.ts`            | 2 つのリリースタグを SemVer 優先・公開日時フォールバックで比較する                            |
| `function` | `export function parseGitHubReleases(raw: unknown): ParsedSiteReleases`                                                                                                              | `src/core/siteReleases.ts`            | GitHub Releases API JSON から最新の安定版・プレリリース情報を抽出する                         |
| `function` | `export function formatAssetSize(bytes: number): string`                                                                                                                             | `src/core/siteReleases.ts`            | バイトサイズを読みやすい単位へ整形する                                                        |
| `function` | `export function formatReleaseDate(iso: string): string`                                                                                                                             | `src/core/siteReleases.ts`            | ISO 8601 日時文字列を YYYY-MM-DD へ整形する                                                   |
| `function` | `export async function fetchGitHubReleases( fetchImpl: typeof fetch = fetch, ): Promise<SiteReleaseFetchResult>`                                                                     | `src/core/siteReleases.ts`            | GitHub Releases API から最新リリース情報を単発取得する                                        |
| `function` | `export function parseTelemetryPublicKeyJson( rawJson: string, ): TelemetryPublicKeyConfig \| null`                                                                                  | `src/core/telemetryService.ts`        | 公開鍵設定 JSON 文字列を検証・解析する                                                        |
| `function` | `export async function exportTelemetryEnvelopeToFile( envelope: EncryptedTelemetryEnvelope, ): Promise<string \| null>`                                                              | `src/core/telemetryService.ts`        | 暗号化済み移動ログ封筒を Tauri 保存ダイアログでローカルへ書き出す                             |
| `function` | `export async function sendTelemetryEnvelopeToDropbox( endpointUrl: string, envelope: EncryptedTelemetryEnvelope, ): Promise<number>`                                                | `src/core/telemetryService.ts`        | 暗号化済み移動ログ封筒を HTTPS Drop Box URL へ POST 送信する                                  |
| `function` | `export function createFailClosedTelemetryCollector(): TelemetryCollector`                                                                                                           | `src/core/telemetryService.ts`        | 既定 optedIn = false（Fail-Closed）で移動ログ収集器を生成する                                 |
| `function` | `export function recordTelemetryIfAllowed( collector: TelemetryCollector, sample: PositionSample, ): boolean`                                                                        | `src/core/telemetryService.ts`        | 同意済みかつデスクトップ環境の場合のみサンプルを記録する                                      |
| `function` | `export function classifyVersionUpgrade( currentVersion: string, candidateVersion: string, ): UpdateScope \| null`                                                                   | `src/core/updater.ts`                 | 現在バージョンと候補バージョンを比較し、同一メジャー更新・メジャー引き上げ・対象外を分類する  |
| `function` | `export function selectUpdateEndpointsFromReleases( rawReleases: unknown, channel: UpdateChannel, currentVersion: string, ): SelectedUpdateEndpoints`                                | `src/core/updater.ts`                 | GitHub Releases 一覧 JSON から同一メジャー優先・メジャー引き上げ別エンドポイントを解決する    |
| `function` | `export function initializeDesktopServices(): () => void`                                                                                                                            | `src/states/desktopState.svelte.ts`   | Tauri 環境起動時に OSC イベント購読・テレメトリ設定復元・自動アップデート確認を初期化する     |
| `function` | `export async function handleStartOsc(): Promise<void>`                                                                                                                              | `src/states/desktopState.svelte.ts`   | VRChat OSC ループバック受信を開始する                                                         |
| `function` | `export async function handleStopOsc(): Promise<void>`                                                                                                                               | `src/states/desktopState.svelte.ts`   | VRChat OSC 受信を停止する                                                                     |
| `function` | `export function setTelemetryOptIn(enabled: boolean): void`                                                                                                                          | `src/states/desktopState.svelte.ts`   | 匿名移動ログ送信の同意状態を切り替える（OFF 時に未送信バッファを即時破棄）                    |
| `function` | `export async function flushTelemetryNow(): Promise<void>`                                                                                                                           | `src/states/desktopState.svelte.ts`   | 未送信の匿名移動ログを今すぐクラウドへ送信する                                                |
| `function` | `export async function applyDesktopUpdate( scope: UpdateScope = "same-major", ): Promise<void>`                                                                                      | `src/states/desktopState.svelte.ts`   | アップデート適用処理（同一メジャーまたは大型）                                                |
| `function` | `export function initializeNavigatorTheme(): void`                                                                                                                                   | `src/states/navigatorState.svelte.ts` | テーマを初期化し、システム配色変更に追従する                                                  |
| `function` | `export function cycleNavigatorTheme(): void`                                                                                                                                        | `src/states/navigatorState.svelte.ts` | テーマモードを切り替える                                                                      |
| `function` | `export function getNavigatorThemeIcon(): string`                                                                                                                                    | `src/states/navigatorState.svelte.ts` | 現在のテーマアイコン名                                                                        |
| `function` | `export function getNavigatorThemeLabel(): string`                                                                                                                                   | `src/states/navigatorState.svelte.ts` | 現在のテーマ表示ラベル                                                                        |
| `function` | `export async function loadCloudMap(): Promise<void>`                                                                                                                                | `src/states/navigatorState.svelte.ts` | クラウドカタログから全レイヤー・道路グラフ・座標変換・初期視点を読み込む                      |
| `function` | `export function setLayerVisible(layerId: string, visible: boolean): void`                                                                                                           | `src/states/navigatorState.svelte.ts` | レイヤーの表示状態を切り替える                                                                |
| `function` | `export function fitAllVisibleLayers(): void`                                                                                                                                        | `src/states/navigatorState.svelte.ts` | 表示中の全レイヤーが収まるようビューポートをフィットする                                      |
| `function` | `export function assignRouteEndpointFromHit( hit: MapFeatureHit, role: "start" \| "goal", ): void`                                                                                   | `src/states/navigatorState.svelte.ts` | 選択中地物の最寄り道路ノードを出発地または目的地へ設定する                                    |
| `function` | `export function runRouteSearch(startId: string, goalId: string): void`                                                                                                              | `src/states/navigatorState.svelte.ts` | 経路を探索して結果を反映する                                                                  |
| `function` | `export function clearActiveRoute(): void`                                                                                                                                           | `src/states/navigatorState.svelte.ts` | 経路をクリアする                                                                              |
| `function` | `export function focusRouteStep(step: RouteGuidanceStep): void`                                                                                                                      | `src/states/navigatorState.svelte.ts` | 案内ステップ位置へ地図中心を移動する                                                          |
| `function` | `export function applyCurrentPositionSnapshot( snapshot: PositionSnapshot \| null, ): void`                                                                                          | `src/states/navigatorState.svelte.ts` | 現在地スナップショットを更新し、経路進行状況を再評価する                                      |
| `pub fn`   | `pub fn run()`                                                                                                                                                                       | `src-tauri/src/lib.rs`                | Tauri アプリケーションを初期化して実行するエントリーポイント                                  |
| `pub fn`   | `pub fn pick_local_map_folder() -> Option<String>`                                                                                                                                   | `src-tauri/src/services/local_map.rs` | ネイティブのフォルダ選択ダイアログを開き、選択されたパスを返す                                |
| `pub fn`   | `pub fn read_local_map_manifest(folder_path: &str) -> Result<LocalMapManifestResult, AppError>`                                                                                      | `src-tauri/src/services/local_map.rs` | ルートフォルダ内の manifest.json を安全に読み込む                                             |
| `pub fn`   | `pub fn read_local_map_text( folder_path: &str, relative_path: &str, ) -> Result<LocalMapTextAsset, AppError>`                                                                       | `src-tauri/src/services/local_map.rs` | ルートフォルダ配下の GeoJSON / JSON ファイルを安全に読み込む                                  |
| `pub fn`   | `pub fn read_local_map_image( folder_path: &str, relative_path: &str, ) -> Result<LocalMapImageAsset, AppError>`                                                                     | `src-tauri/src/services/local_map.rs` | ルートフォルダ配下のラスター画像を安全に読み込み、Base64 data:image/ URL として返す           |
| `pub fn`   | `pub fn normalize_relative_path(raw: &str) -> Result<String, AppError>`                                                                                                              | `src-tauri/src/services/local_map.rs` | 相対パスからトラバーサル・バックスラッシュ・制御文字・絶対パスを排除して正規化する            |
| `pub fn`   | `pub fn is_finished(&self) -> bool`                                                                                                                                                  | `src-tauri/src/services/osc.rs`       | 受信タスクが終了済みかどうかを返す                                                            |
| `pub fn`   | `pub async fn stop(self)`                                                                                                                                                            | `src-tauri/src/services/osc.rs`       | 受信ループへ停止通知を送り、UDP ソケットが解放されるまで待機する                              |
| `pub fn`   | `pub fn signal_stop(self)`                                                                                                                                                           | `src-tauri/src/services/osc.rs`       | 非同期待機なしで停止シグナルを送りタスクを中断する（アプリ終了時用）                          |
| `pub fn`   | `pub fn new() -> Self`                                                                                                                                                               | `src-tauri/src/services/osc.rs`       | 既定状態でコンテナを初期化する                                                                |
| `pub fn`   | `pub fn status(&self) -> OscStatus`                                                                                                                                                  | `src-tauri/src/services/osc.rs`       | 現在の稼働ステータスを取得する                                                                |
| `pub fn`   | `pub fn take_running(&self) -> Option<OscRunning>`                                                                                                                                   | `src-tauri/src/services/osc.rs`       | 稼働中ハンドルを取り出す                                                                      |
| `pub fn`   | `pub fn set_running(&self, config: OscConfig, running: OscRunning)`                                                                                                                  | `src-tauri/src/services/osc.rs`       | 稼働中ハンドルと適用設定を保存する                                                            |
| `pub fn`   | `pub fn latest_pose_arc(&self) -> Arc<Mutex<Option<Pose>>>`                                                                                                                          | `src-tauri/src/services/osc.rs`       | 最新座標保持バッファの参照を返す                                                              |
| `pub fn`   | `pub fn last_received_at_arc(&self) -> Arc<Mutex<Option<DateTime<Utc>>>>`                                                                                                            | `src-tauri/src/services/osc.rs`       | 最終受信時刻保持バッファの参照を返す                                                          |
| `pub fn`   | `pub fn global_osc_state() -> Arc<OscState>`                                                                                                                                         | `src-tauri/src/services/osc.rs`       | アプリ全体で共有する OscState を取得する                                                      |
| `pub fn`   | `pub fn stop_global_osc_on_shutdown()`                                                                                                                                               | `src-tauri/src/services/osc.rs`       | 終了・アップデート前にグローバル OSC 受信タスクを即時停止する                                 |
| `pub fn`   | `pub fn new() -> Self`                                                                                                                                                               | `src-tauri/src/services/osc.rs`       | 既定設定（127.0.0.1 / 受信 9001）でサービスを生成する                                         |
| `pub fn`   | `pub fn is_listening(&self) -> bool`                                                                                                                                                 | `src-tauri/src/services/osc.rs`       | OSC 受信ループが稼働中かどうかを返す                                                          |
| `pub fn`   | `pub fn take_running(&mut self) -> Option<OscRunning>`                                                                                                                               | `src-tauri/src/services/osc.rs`       | 稼働中ハンドルを取り出す                                                                      |
| `pub fn`   | `pub fn set_running(&mut self, config: OscConfig, running: OscRunning)`                                                                                                              | `src-tauri/src/services/osc.rs`       | 稼働中ハンドルと適用設定を登録する                                                            |
| `pub fn`   | `pub fn status( &self, latest_pose: Option<Pose>, last_received_at: Option<DateTime<Utc>>, ) -> OscStatus`                                                                           | `src-tauri/src/services/osc.rs`       | 現在の稼働ステータススナップショットを構築する                                                |
| `pub fn`   | `pub fn validate_osc_config(config: OscConfig) -> Result<OscConfig, AppError>`                                                                                                       | `src-tauri/src/services/osc.rs`       | OSC 接続設定を検証・正規化する（ループバックアドレスのみ許可）                                |
| `pub fn`   | `pub fn validate_envelope_json(raw_json: &str) -> Result<(), AppError>`                                                                                                              | `src-tauri/src/services/telemetry.rs` | 封筒 JSON のスキーマ・暗号方式・サイズ上限を検証する                                          |
| `pub fn`   | `pub fn validate_dropbox_url(raw_url: &str) -> Result<Url, AppError>`                                                                                                                | `src-tauri/src/services/telemetry.rs` | HTTPS Drop Box エンドポイント URL を厳格検証する（内部ネットワーク送信を拒否）                |
| `pub fn`   | `pub fn save_telemetry_envelope_dialog(envelope_json: &str) -> Result<Option<String>, AppError>`                                                                                     | `src-tauri/src/services/telemetry.rs` | 暗号化済み移動ログ封筒を保存ダイアログでローカルファイルへ書き出す                            |
| `pub fn`   | `pub async fn post_telemetry_envelope( endpoint_url: &str, envelope_json: &str, ) -> Result<u16, AppError>`                                                                          | `src-tauri/src/services/telemetry.rs` | 暗号化済み移動ログ封筒を指定 HTTPS Drop Box URL へ POST 送信する                              |
| `pub fn`   | `pub fn parse_allowed_update_url(endpoint: &str) -> Result<Url, String>`                                                                                                             | `src-tauri/src/services/updater.rs`   | 指定エンドポイント URL をパースし、公式リポジトリの latest.json であることを厳格検証する      |
| `pub fn`   | `pub async fn check_update_with_endpoint( app: AppHandle, endpoint: String, ) -> Result<UpdateCheckInfo, String>`                                                                    | `src-tauri/src/services/updater.rs`   | 指定したエンドポイントで最新アップデートの有無を確認する                                      |
| `pub fn`   | `pub async fn install_update_with_endpoint( app: AppHandle, endpoint: String, ) -> Result<UpdateInstallResult, String>`                                                              | `src-tauri/src/services/updater.rs`   | 指定したエンドポイントのアップデートをダウンロード・インストールし進捗イベントを送出する      |

## 5. 品質メトリクス

### 800 行超ファイル警告

- なし（全モジュールが 800 行以下です）

### doc 未記載の公開要素

- `src/core/platform.ts` — `function readStorageString`
- `src/core/platform.ts` — `function readStorageString`

<!-- manual:start -->
<!-- ここにリポジトリ固有の設計メモや運用図を追記できます（再生成時に保持されます） -->
<!-- manual:end -->
