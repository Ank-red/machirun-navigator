# Machirun Navigator

VRChat ワールド「町林市」のローカルマップ・バス路線・施設 GeoJSON レイヤーを閲覧するための Private 開発用ビューアです。

## 主な機能

- CRS84 形式の GeoJSON レイヤー（`Point` / `LineString` / `MultiLineString` / `Polygon`）の Canvas 描画
- カテゴリ別（バス路線・バス停・公共施設・観光・店舗）および個別レイヤーの ON/OFF 切替
- 停留所・施設・店舗のキーワード検索とフォーカス移動
- マウス／タッチによるパン・ホイールズーム・全体表示フィット・地物クリック詳細表示
- 背景画像（単一オルソ画像）のローカル読込、XYZ タイル URL の設定、不透明度調整（未配置時は経緯度グリッド背景へフォールバック）
- ブラウザからの追加 GeoJSON 読込

## ローカルデータの配置と同期

1. 未許諾・ローカル検証用の GeoJSON ファイル群をリポジトリ直下の `layers/` に配置します（`layers/` と `public/local-map/` は `.gitignore` により Git 追跡対象外です）。
2. 背景タイル設定を使う場合は `layers/tiles.json` を配置できます（任意）。
3. 以下のコマンドで `public/local-map/` へ同期し、`manifest.json` を生成します。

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
```

## データ保護ポリシー

本リポジトリは Private (`UNLICENSED`) です。`layers/*.json` および `public/local-map/` 配下のローカルテストデータは絶対にコミット・プッシュしないでください。
