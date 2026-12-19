# コーディング規約

## ファイル構成・サイズ

- 1 ファイル 400 行以下を目標とし、800 行を超えない。
- 各ソースファイル先頭に 1 行責務 JSDoc（または HTML コメント）を記述する。

## TypeScript / Svelte 5

- `import type` は文レベルで使用する（`verbatimModuleSyntax: true`）。
- 相対 import には `.ts` 拡張子を明示する。
- リアクティブ状態を外部へ渡す・永続化する際は `$state.snapshot()` を使用する。
- 外部 JSON や GeoJSON はプロトタイプ汚染対策（`__proto__` / `constructor` / `prototype` 排除）および座標有限値検証を通してから利用する。

## 依存境界

- `@ankred/toolkit-dev` は Vite ビルド設定・型定義・開発 CLI のみ利用し、ブラウザ実行コードからは import しない。
- `@ankred/toolkit-ui`（`MPL-2.0 OR GPL-3.0-only`）は UI / テーマ補助として利用可。
