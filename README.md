# Machirun Navigator

VRChat ワールド「町林市」向けのインタラクティブ地図・路線・経路案内アプリ（Web PWA / Tauri v2 デスクトップ両対応）です。

## 主な機能

- クラウド地図（`https://maps.machirun.ank.red/catalog.json`）からの全ベクターレイヤー・道路グラフ自動読込
- バス路線・停留所・施設・店舗などのレイヤー表示切替・検索・詳細シート表示
- 道路網・バス路線に基づく経路探索と右左折案内ステップ表示
- Web 版は PWA 対応（ホーム画面追加・オフライン時の基本画面表示）
- デスクトップ版専用機能:
  - VRChat 現在地連携（ループバック限定 OSC `/usercamera/Pose` 受信・既定 UDP `9001`）
  - SteamVR オーバーレイ（手首／視界固定パッシブミニマップ）
  - 既定オフの匿名移動ログ送信協力（道路網の自動構築に活用、60 秒周期で送信）
  - 公式 GitHub Releases によるソフトウェア自動更新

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
