# AGENTS.md — Machirun Navigator

## 1. 共通規約の参照

- `../ankred-handler-one/README/agents.md`（ローカル並列配置時のみ参照）
- `../ankred-handler-one/README/common.md`（ローカル並列配置時のみ参照）
- `../ankred-handler-one/README/web-svelte.md`（ローカル並列配置時のみ参照）
- `../ankred-handler-one/README/rust-tauri.md`（ローカル並列配置時のみ参照）

---

## 2. プロジェクト概要と構成方針

**Machirun Navigator** は、VRChat ワールド「町林市」向けの地図・路線・経路案内アプリです（Web PWA / Tauri v2 デスクトップ両対応、Public / `GPL-3.0-only`）。

- `README.md`: 利用者向け概要・使い方（アプリ内蔵ガイド兼用）
- 単一 DOM マウント＆レスポンシブ: `index.html` に `div#app` を置かず `document.body` 直下へマウントし、アプリ全体の骨格と PC 左レール／モバイル下部ボトムバーの切替は `aquarim` 標準の `TectShell` + `AppNav` + `TectStage` の単一 DOM 構成で自動切替する（二重タブバー禁止）。
- フォント・数値整列: `@fontsource-variable/noto-sans-jp` と `@fontsource/monaspace-neon`（`calt`・`tnum`・`tabular-nums`）を同梱し、外部フォント CDN を参照しない。

---

## 3. リポジトリ固有の境界制約・セキュリティ不変条件

- **未許諾測量データの Git 管理厳禁**: `/layers/` および `/public/local-map/` 配下の GeoJSON・タイル画像等は絶対に Git 管理下へ入れないこと（`tests/gitSafety.test.ts` で追跡・ステージ漏れゼロを保証）。
- **`@ankred/toolkit-dev` のランタイム非依存**: ビルド設定（`@ankred/toolkit-dev/vite`）・型（`env`）・開発 CLI のみ利用し、ブラウザ実行コードからランタイム import しない。
- **Tauri CSP ワイルドカード禁止・SSRF 防御**: `src-tauri/tauri.conf.json` の CSP に `*` / `https:` / `http:` の単独ワイルドカードを含めず、実利用する公式オリジンおよびローカル・Tauri 内部スキームのみに限定する（`tests/cspPolicy.test.ts` で自動検証）。テレメトリ送信（`src-tauri/src/services/telemetry.rs`）は `https` 必須・リダイレクト無効・非パブリック IP 事前 DNS 解決拒否を維持する。
- **テレメトリ送信のオプトイン原則・E2EE 暗号化必須**: 移動ログ収集はオプトイン限定（既定 `false` / Fail-Closed）とし、`@ankred/toolkit-machirun/cloud` の `CloudTelemetrySender`（`requireEncryption: true`）経由で送信する。
- **ループバック限定 OSC・単一テレメトリ送信調停**: OSC 受信（`OSCQuery` 動的空きポート自動割当および固定ポート Leader/Follower 共有リレー）と複数アプリ間の単一テレメトリ送信オーナー調停は `toolkit-machirun` を用い、ループバックアドレス限定とする。SteamVR オーバーレイは `toolkit-vr` の `OverlayUiConfig` と受動接続（`start_passive`）を用い、強制起動を行わない。
- **Web 版とデスクトップ版の分離**: `src/core/platform.ts` の `IS_TAURI_BUILD` および `IS_TAURI` により Web PWA ビルドから `@tauri-apps/*` ランタイムコードを分離し、Tauri ビルドでは `VitePWA` を無効化する。

---

## 4. 検証ゲート

- ローカル地図同期（配置時）: `bun run sync:local-map`
- 整形・設定／CSS 自動ソート: `bun run fmt`
- 静的解析・型・Clippy・フォーマット検査: `bun run check`
- 単体テスト（TS / Rust）: `bun test` / `cargo test --manifest-path src-tauri/Cargo.toml --lib`
- 本番ビルド検証: `bun run build`
- UI 変更時は `chrome-devtools` MCP で PC（`1280×800`）・モバイル（`390×844`）・テーマ切替・コンソールエラー 0 件を実測確認すること。
