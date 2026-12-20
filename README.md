# Machirun Navigator

VRChat ワールド「町林市」向けのマップ・路線・経路探索・施設レイヤー閲覧アプリ（Web / Tauri v2 デスクトップ両対応）です。

## 主な機能

- `@ankred/toolkit-machirun` ベースの統一地図キャンバス（GeoJSON レイヤー描画・Web Mercator XYZ タイル・LRU キャッシュ）
- ローカル `/local-map/manifest.json`・リモート HTTPS `MapManifestV2`（`VITE_MAP_MANIFEST_URL` 対応）・PC 内地図フォルダ（デスクトップ版のみ）の配信ソース切替
- オルソ画像背景の読込・不透明度・`bounds`（地理座標）／`worldBounds`（ワールド座標）相互調整
- 道路・バス路線レイヤーからの道路グラフ自動構築と A* 経路探索・右左折案内パネル
- デスクトップ版専用機能:
  - ループバック限定（`127.0.0.1` / `localhost` / `::1`）VRChat OSC `/usercamera/Pose` 位置受信（既定 UDP `9001`）
  - 既定オフの任意 E2EE 移動ログ収集（公開鍵暗号化封筒ファイル保存／HTTPS Drop Box 送信）
  - 公式 GitHub Releases によるソフトウェア自動更新

## ローカルデータの配置と同期

1. 未許諾・ローカル検証用の GeoJSON ファイル群をリポジトリ直下の `layers/` に配置します（`layers/` と `public/local-map/` は Git 追跡対象外です）。
2. 以下のコマンドで `public/local-map/` へ同期し、`MapManifestV2` 形式の `manifest.json` を生成します。

```bash
bun run sync:local-map
```

## 開発・検証コマンド

```bash
bun install
bun run dev
bun run check
bun test
bun run build
bun run build:site
```

## データ保護ポリシー

本リポジトリのソースコードは `GPL-3.0-only` です。ただし、`layers/*.json` および `public/local-map/` 配下のローカルテストデータは絶対にコミット・プッシュしないでください。
