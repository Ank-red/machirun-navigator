# 開発者向けガイド（Machirun Navigator）

## アーキテクチャ概要

- フロントエンド: Svelte 5 + Vite + BeerCSS v5 + `@ankred/toolkit-machirun`
- バックエンド（デスクトップ版）: Tauri v2 (`src-tauri/`, Rust edition 2024, `commands/` → `services/` → `models/` + `error.rs`)
- 公式配布サイト: `site/` → `dist-site/`（`bun run build:site`）

## Web 版とデスクトップ版の境界

`src/core/platform.ts` の `IS_TAURI` により、Web ブラウザ版では以下のデスクトップ専用機能・UI を完全に非表示にします。

1. OSC 位置受信設定
2. オプトイン移動ログ収集設定
3. ローカル地図フォルダ読込 UI
4. 情報タブの「ソフトウェア更新」カード・ヘッダー更新通知ボタン・起動時更新チェック

## 自動アップデート署名鍵（要差し替え）

`src-tauri/tauri.conf.json` の `plugins.updater.pubkey` には初期プレースホルダー鍵が設定されています。
初回リリース前に専用鍵ペアを生成し、`pubkey` と GitHub Actions Secrets（`TAURI_SIGNING_PRIVATE_KEY` / `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`）へ登録してください。

```bash
bun tauri signer generate -w ~/.tauri/machirun-navigator.key
```

## リモート地図配信・環境変数

- `VITE_MAP_MANIFEST_URL`: 既定リモート `MapManifestV2` の HTTPS URL
- `VITE_TELEMETRY_DROPBOX_URL`: 任意の HTTPS Drop Box 既定 URL

## 検証コマンド

```bash
bun run check
bun test
bun run build
bun run build:site
cargo fmt --manifest-path src-tauri/Cargo.toml -- --check
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml --lib
```
