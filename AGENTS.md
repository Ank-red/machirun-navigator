# AGENTS.md — machirun-navigator

## リポジトリ概要

- 種別: Public（`"private": true` / `"license": "GPL-3.0-only"`）
- 技術スタック: Bun + Vite + Svelte 5 + BeerCSS v5 + `@ankred/toolkit-ui`
- 主目的: VRChat ワールド「町林市」のローカルマップ・バス路線・施設 GeoJSON レイヤー閲覧アプリ

## 不変条件（厳守）

1. **未許諾データ・ローカル測量データのコミット・push 厳禁**: `/layers/` および `/public/local-map/` 配下の GeoJSON・タイル画像等は絶対に Git 管理下へ入れてはならない。
2. **ランタイム依存の境界**: `@ankred/toolkit-dev` はビルド設定（`@ankred/toolkit-dev/vite`）・型（`env`）・開発 CLI のみ利用し、ブラウザ実行コードからランタイム import しない。
3. **ファイルサイズ規律**: 本体コードは 1 ファイル 400 行以下を目標とし、800 行を超えない。
4. **Svelte 5 / TypeScript 規律**: 文レベル `import type`、相対 import の `.ts` 拡張子明示、`$state.snapshot()` 厳守、各ソースファイル先頭に 1 行責務 JSDoc を付与する。

## 検証コマンド

- `bun run sync:local-map`: ローカル `layers/*.json` を `public/local-map/` へ同期して `manifest.json` を生成する。
- `bun run check`: `svelte-check` / `bun check --no-script` / `bun fmt`
- `bun test`: 単体テストおよび Git 非追跡安全テスト（`tests/gitSafety.test.ts`）
- `bun run build`: 本番ビルド
