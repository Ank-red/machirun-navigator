# AGENTS.md — Machirun Navigator

## 1. 共通規約の参照（作業開始前に必読）

本リポジトリでは、ワークスペース先頭の共通フォルダ `ankred-handler-one`（ローカル並列配置時のみ参照）の以下ルールを適用する。
※個別ルールと競合する場合は、本ファイルおよび本リポジトリ内の仕様書を優先する。

- 行動・運用ルール: `../ankred-handler-one/README/agents.md`（ローカル並列配置時のみ参照）
- 共通コーディング規約: `../ankred-handler-one/README/common.md`（ローカル並列配置時のみ参照）
- 適用スタック規約:
  - `../ankred-handler-one/README/web-svelte.md`（ローカル並列配置時のみ参照）
  - `../ankred-handler-one/README/rust-tauri.md`（ローカル並列配置時のみ参照）

※単体リポジトリのみを開いており `../ankred-handler-one/` が存在しない場合は、本ファイル・[`README/DEVELOPMENT.md`](./README/DEVELOPMENT.md)・[`README/CODING_STANDARDS.md`](./README/CODING_STANDARDS.md) に従って作業すること。

## 2. プロジェクト概要・開発運用

**Machirun Navigator** は、VRChat ワールド「町林市」向けの地図・路線・経路案内アプリ（Web PWA / Tauri v2 デスクトップ両対応、Public / `GPL-3.0-only`）である。

主要ドキュメント：

- エンドユーザー向け概要・使い方（アプリ内蔵ガイド兼用）: [`README.md`](./README.md)
- 開発手順・ビルド・検証・リリース運用: [`README/DEVELOPMENT.md`](./README/DEVELOPMENT.md)
- 固有コーディング規約: [`README/CODING_STANDARDS.md`](./README/CODING_STANDARDS.md)
- 構成仕様書: [`README/ARCHITECTURE.md`](./README/ARCHITECTURE.md)
- 更新履歴: [`README/CHANGELOG.md`](./README/CHANGELOG.md)
- ライセンス: [GNU General Public License v3.0 (`GPL-3.0-only`)](./LICENSE)

### ブランチ・PR・コミット運用

- **`develop` 統合 → `prime` PR 原則**: `prime` への直接コミット・直接 push を禁止し、開発・修正は `develop` へ集約して全検証ゲート通過後に `develop` → `prime` の Pull Request を発行する。
- **LTS ブランチ**: 旧メジャーの LTS 保守を行う場合は保護ブランチ `lts/v<MAJOR>`（サポート終了時に削除）を用いる。
- **コミット・リリース**: 接頭辞は `Add:` / `Change:` / `Fix:` / `Remove:` / `Dev:` の 5 種のみとし、前 4 種の 1 行目には関数名・ファイル名・技術専門用語を書かない。バージョン更新（`bun run release`）は開発者が実施する。
- **ランタイム・ツール**: フロントエンドスクリプトは `bun --bun` 経由で実行し、外部 Linter / Formatter は導入しない。

## 3. リポジトリ固有の境界制約・不変条件

- **未許諾測量データの Git 管理厳禁**: `/layers/` および `/public/local-map/` 配下の GeoJSON・タイル画像等は絶対に Git 管理下へ入れてはならない（`tests/gitSafety.test.ts` で追跡・ステージ漏れゼロを保証）。
- **`@ankred/toolkit-dev` のランタイム非依存**: ビルド設定（`@ankred/toolkit-dev/vite`）・型（`env`）・開発 CLI のみ利用し、ブラウザ実行コードからランタイム import しない。
- **Tauri CSP ワイルドカード禁止**: `src-tauri/tauri.conf.json` の CSP に `*` / `https:` / `http:` の単独ワイルドカードを含めず、実利用する公式オリジンおよびローカル・Tauri 内部スキームのみに限定する（`tests/cspPolicy.test.ts` で自動検証）。
- **テレメトリ送信のオプトイン原則・E2EE 暗号化必須**: 移動ログ収集はオプトイン限定（既定 `false` / Fail-Closed）とし、`@ankred/toolkit-machirun/cloud` の `CloudTelemetrySender`（`requireEncryption: true`・3D ワールド境界フィルタ・世代番号中断）経由で送信する。
- **ループバック限定 OSC・単一テレメトリ送信調停と安全 IPC 境界**: OSC 受信（`OSCQuery` 動的空きポート自動割当および固定ポート Leader/Follower 共有リレー）と複数アプリ間の単一テレメトリ送信オーナー調停は `toolkit-machirun` を用い、ループバックアドレス限定とする。SteamVR オーバーレイは `toolkit-vr` の `OverlayUiConfig`（ローカルパス項目非含有）と受動接続（`start_passive`）を用い、強制起動を行わない。
- **Web 版とデスクトップ版の分離**: `src/core/platform.ts` の `IS_TAURI_BUILD`（ビルド時定数）および `IS_TAURI`（実行時判定）により、Web PWA ビルドから `@tauri-apps/*` ランタイムコードを分離し、Tauri ビルドでは `VitePWA` を無効化する。
- **Public (`GPL-3.0-only`) 境界厳守**: Private リポジトリへ依存してはならない。公開 Markdown 内に `../ankred-handler-one/` への Markdown リンク記法を書かず、非リンクのインラインコード表記とする。

## 4. 検証ゲート

変更時は完了前に以下がエラー・警告ゼロで通過することを確認する：

- **フロントエンド**:
  - `bun run sync:local-map`（ローカル `layers/*.json` 配置時）
  - `bun run check`
  - `bun test`（`tests/gitSafety.test.ts`・`tests/cspPolicy.test.ts` 含む）
  - `bun run build`
- **バックエンド（`src-tauri/`）**:
  - `cargo fmt --manifest-path src-tauri/Cargo.toml -- --check`
  - `cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings`
  - `cargo test --manifest-path src-tauri/Cargo.toml --lib`
- **UI 変更時**: `bun run dev` または `bun run preview` を起動し、`chrome-devtools` MCP で PC 幅（`1280×800`）・モバイル幅（`390×844`）・ライト／ダークテーマ・コンソールエラー 0 件を実測確認する。`window.__TAURI_INTERNALS__` 不在時の安全なブラウザモックフォールバックを維持し、検証後はサーバープロセスを停止する。
