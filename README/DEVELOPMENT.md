# 開発ガイド

## 前提環境

- Bun 1.4+
- TypeScript 6.0+
- Vite 8 + Svelte 5 + BeerCSS v5

## 日常の開発手順

1. `bun install` で依存関係をインストールします。
2. ローカル GeoJSON がある場合、`bun run sync:local-map` で `public/local-map/` を生成します。
3. `bun run dev` でローカルサーバーを起動します。
4. 変更後は `bun run check`・`bun test`・`bun run build` を実行して全通過を確認します。

## 安全ゲート

`tests/gitSafety.test.ts` は `git ls-files` および `git status --porcelain` に `layers/`・`public/local-map/` が 1 件も存在しないことを機械検証します。
