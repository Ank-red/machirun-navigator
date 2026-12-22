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

### 未使用のローカル地図ブリッジの位置づけ

`src/core/localMapBridge.ts`（および対応する `src-tauri/src/commands/local_map.rs` / `src-tauri/src/services/local_map.rs`）は、現在のクラウド地図配信フローでは未接続ですが、将来のローカル地図フォルダ直接読込機能への拡張用として保持しています。

## 自動アップデート署名鍵（ANKRED 共通鍵運用）

ANKRED の公開 Tauri アプリでは共通の minisign 署名鍵を使用します。
`src-tauri/tauri.conf.json` の `plugins.updater.pubkey` には共通公開鍵（`~/.tauri/ankred-tauri-updater.key.pub`）の内容を設定し、共通秘密鍵（`~/.tauri/ankred-tauri-updater.key`）およびパスワードを GitHub Actions Secrets（`TAURI_SIGNING_PRIVATE_KEY` / `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`）へ登録してください。

- リポジトリ個別の新規鍵ペアは生成せず、共通鍵ペアをローカル（Git 管理外）で一元管理します。
- 秘密鍵およびパスワードは絶対にリポジトリへコミット・公開しないでください。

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
