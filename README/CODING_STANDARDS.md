# コーディング規約 — Machirun Navigator

## 適用する共通規約

- 行動・運用ルール: `../ankred-handler-one/COMMON_AGENTS.md`（ローカル並列配置時のみ参照）
- 全プロジェクト共通規約: `../ankred-handler-one/standards/common.md`（ローカル並列配置時のみ参照）
- Svelte 5 / TypeScript / BeerCSS 規約: `../ankred-handler-one/standards/stack-svelte-ts.md`（ローカル並列配置時のみ参照）
- Rust / Tauri v2 規約: `../ankred-handler-one/standards/stack-rust-tauri.md`（ローカル並列配置時のみ参照）

## TypeScript / Svelte 5（固有ルール）

- 各ソースファイル先頭に 1 行責務 JSDoc（または HTML コメント）を記述する。
- リアクティブ状態を外部へ渡す・永続化する際は `$state.snapshot()` を使用する。
- 外部 JSON や GeoJSON はプロトタイプ汚染対策（`__proto__` / `constructor` / `prototype` 排除）および座標有限値検証を通してから利用する。

## UI 構造・フォント・アクセシビリティ

- **単一 DOM マウント**: `index.html` に `div#app` 等のラッパーを置かず、`src/main.ts` から `document.body` 直下へマウントする。
- **単一 DOM レスポンシブ**: PC 上部バー／モバイル下部ボトムバーの切替は `AppNavBar.svelte` の単一 `<nav>` を CSS Grid 配置のみで切り替える。`display: none` による二重タブバーを持たない。
- **見出し階層**: `h1`（`BarHeader`）→ `h2`（ドロワー／設定ダイアログ見出し）→ `h3` → `h4` の順序を守り、レベルを飛び越えない（`DesktopSettingsCard` は文脈に応じて `h3` / `h4` を選択する）。
- **フォント構成**: `@fontsource-variable/noto-sans-jp`（`Noto Sans JP Variable` 単体）と `@fontsource/monaspace-neon`（`Monaspace Neon`）を同梱し、外部フォント CDN（`fonts.googleapis.com` / `fonts.gstatic.com` / `cdn.jsdelivr.net` 等）を参照しない。BeerCSS 同梱 CSS の不要フォント定義・CDN フォールバックは `scripts/viteBeerCssFonts.ts` で除外する。
- **数値整列**: 座標・距離・速度・件数・バージョン表示は共通 `.mono`（`code` / `.ank-version-text` 含む）で `Monaspace Neon` + `"calt" 1` + `"tnum" 1` + `font-variant-numeric: tabular-nums` を適用する。
- **キーボード操作・モーション配慮**: `:focus-visible`（検索ピルは `:focus-within`）と `@media (prefers-reduced-motion: reduce)` を必須とする。共通ショートカットは `src/core/keyboardShortcuts.ts` で管理し、`Ctrl+,` / `Meta+,`（設定開閉）・`/`（検索フォーカス、入力欄外のみ）・`Escape`（最前面 1 層の安全な閉じ）と対応する `aria-keyshortcuts` を維持する。

## 依存境界・ライセンス

- `@ankred/toolkit-dev` は Vite ビルド設定・型定義・開発 CLI のみ利用し、ブラウザ実行コードからは import しない。
- 本アプリのソースコードは `GPL-3.0-only` とする。共通基盤パッケージ（`@ankred/toolkit-ui`・`@ankred/toolkit-machirun`・`toolkit-vr`）は `MPL-2.0` 単一ライセンスのファイル単位コピーレフト境界で利用する。

## セキュリティ不変条件（CSP / SSRF / ローカルデータ保護）

- **Tauri CSP**: `src-tauri/tauri.conf.json` の CSP に `*` / `https:` / `http:` の単独ワイルドカードを含めず、`connect-src` / `img-src` は実利用する公式オリジン（`maps.machirun.ank.red`・GitHub Releases 関連）およびローカル・Tauri 内部スキームのみに限定する（`tests/cspPolicy.test.ts` で自動検証）。
- **外部送信（SSRF 防止）**: テレメトリ Drop Box 送信（`src-tauri/src/services/telemetry.rs`）は `https` 必須・リダイレクト無効とし、認証情報・フラグメント・ローカルホスト・非パブリック IP（IPv4/IPv6 および IPv4 射影アドレス含む）を事前 DNS 解決後に拒否し、検証済みアドレスへ接続を固定する。
- **ローカル地図・OSC 境界**: `src-tauri/src/services/local_map.rs` はパストラバーサル・シンボリックリンク・許可外拡張子・サイズ上限超過を拒否する。OSC 受信はループバックアドレス限定とする。
- **未公開データ保護**: `layers/` および `public/local-map/` 配下のデータは Git 管理対象外とし、`tests/gitSafety.test.ts` で追跡・ステージ漏れゼロを保証する。
