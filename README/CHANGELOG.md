# 更新履歴

## [1.1.4] - 2027-01-02

### 🐛 修正

- 画面レイアウトを共通デザインに統一しスマホ表示で下部タブバーがはみ出る不具合を修正 ([`29e7a4b`](https://github.com/Ank-red/machirun-navigator/commit/29e7a4b))

## [1.1.2] - 2027-01-02

### 🛠️ 変更・改善

- Web 版の通信保護設定を強化 ([`d285b5d`](https://github.com/Ank-red/machirun-navigator/commit/d285b5d))

## [1.1.1] - 2027-01-02

### 🛠️ 変更・改善

- 移動ログの保持上限を6万件へ拡大し送信間隔を5分ごとに最適化 ([`1c593e8`](https://github.com/Ank-red/machirun-navigator/commit/1c593e8))

### 🐛 修正

- 受信先アドレスに不正な値を入力したときのエラー表示と保存防止を追加 ([`8e00b96`](https://github.com/Ank-red/machirun-navigator/commit/8e00b96))
- 施設検索の精度とモバイル画面での重なり表示およびタブ復帰の不具合を修正 ([`29bf8a2`](https://github.com/Ank-red/machirun-navigator/commit/29bf8a2))

## [1.1.0] - 2027-01-01

### 🛠️ 変更・改善

- 移動ログの記録間隔をきめ細かく最適化し車両らしさ指標とカメラの向きを送信に対応 ([`b754910`](https://github.com/Ank-red/machirun-navigator/commit/b754910))

## [1.1.0-pre.1] - 2026-12-31

### 🛠️ 変更・改善

- アプリ全体の画面デザインを刷新し経路探索の地点絞り込みや設定操作を改善 ([`8af3ba4`](https://github.com/Ank-red/machirun-navigator/commit/8af3ba4))

### 🐛 修正

- 現在地受信の切替競合を防ぎ画面上部の重複ヘッダーをタイトルバーへ統合 ([`5b94712`](https://github.com/Ank-red/machirun-navigator/commit/5b94712))

## [1.0.8-pre.2] - 2026-12-28

### 🛠️ 変更・改善

- 複数アプリの同時起動時も現在地連携のポート競合や移動ログの重複送信が起きないよう改善 ([`8d55b6c`](https://github.com/Ank-red/machirun-navigator/commit/8d55b6c))

## [1.0.8-pre.1] - 2026-12-26

### 🐛 修正

- 自動更新の適用に失敗したとき停止した連携機能の再開方法が案内されるよう改善 ([`aab82bf`](https://github.com/Ank-red/machirun-navigator/commit/aab82bf))

## [1.0.7] - 2026-12-24

### 🐛 修正

- アプリ更新適用時に共有受信の引き継ぎ通知が完了してから終了するよう改善 ([`1aaa056`](https://github.com/Ank-red/machirun-navigator/commit/1aaa056))

## [1.0.7-pre.3] - 2026-12-24

### 🐛 修正

- 高頻度の位置入力時の速度更新と混在バンドル中継時の不要データ除去を修正 ([`0347c6d`](https://github.com/Ank-red/machirun-navigator/commit/0347c6d))

## [1.0.7-pre.2] - 2026-12-24

### 🐛 修正

- 経路案内・暗号送信の安全性向上とキャッシュおよび通信共有の不具合を修正 ([`36232d5`](https://github.com/Ank-red/machirun-navigator/commit/36232d5))

## [1.0.7-pre.1] - 2026-12-24

### ✨ 追加

- OSC カメラ 6DoF 姿勢からの移動モード推定（vehicle/foot）をテレメトリへ統合 ([`839da93`](https://github.com/Ank-red/machirun-navigator/commit/839da93))

### 🐛 修正

- 町林市の実測量範囲に合わせて地図の基準範囲と全体表示を整合 ([`5ec3724`](https://github.com/Ank-red/machirun-navigator/commit/5ec3724))

## [1.0.6-pre.2] - 2026-12-23

### 🛠️ 変更・改善

- ロゴと画面の基調カラーを新しい配色に刷新 ([`f6139ea`](https://github.com/Ank-red/machirun-navigator/commit/f6139ea))

### 🐛 修正

- ナビゲーションバーと地図が横に並んで表示が崩れる不具合を修正 ([`ec55aa0`](https://github.com/Ank-red/machirun-navigator/commit/ec55aa0))

## [1.0.6-pre.1] - 2026-12-23

### 🛠️ 変更・改善

- キーボード操作での設定開閉・検索移動・パネル閉じと表示の整列・読みやすさを改善 ([`ab1d802`](https://github.com/Ank-red/machirun-navigator/commit/ab1d802))

## [1.0.5] - 2026-12-23

### 🐛 修正

- 画面内の外部通信や画像読み込みの接続先を公式配布元のみに限定 ([`b69352a`](https://github.com/Ank-red/machirun-navigator/commit/b69352a))

## [1.0.4] - 2026-12-23

### 🛠️ 変更・改善

- 全面地図と共通設定画面へ刷新し、更新時の視点保持と背景・鉄道表示に対応 ([`cede1ab`](https://github.com/Ank-red/machirun-navigator/commit/cede1ab))

## [1.0.3] - 2026-12-23

### 🐛 修正

- 移動ログの外部送信時に意図しない内部宛先へ接続しないよう確認を強化 ([`0a41c9b`](https://github.com/Ank-red/machirun-navigator/commit/0a41c9b))

## [1.0.2] - 2026-12-23

### 🛠️ 変更・改善

- アプリのロゴとアイコンを刷新し専用タイトルバーを導入 ([`50713ed`](https://github.com/Ank-red/machirun-navigator/commit/50713ed))
- 統合ポータル配下からの配信と新しい配布ページ案内へ対応 ([`c0059a0`](https://github.com/Ank-red/machirun-navigator/commit/c0059a0))

### 🐛 修正

- 接続ポート設定の再起動保持と関連アプリとの同時受信に対応 ([`a9271be`](https://github.com/Ank-red/machirun-navigator/commit/a9271be))

## [1.0.1] - 2026-12-23

### 🐛 修正

- VRオーバーレイが数分で描画停止する問題と複数アプリ併用時のミニマップ更新停止を修正 ([`f916c51`](https://github.com/Ank-red/machirun-navigator/commit/f916c51))

## [1.0.0] - 2026-12-22

### 🐛 修正

- 地図操作や待機中の負荷を抑え VR 表示の更新を軽量化 ([`2b67c18`](https://github.com/Ank-red/machirun-navigator/commit/2b67c18))
- 仮想空間ミニマップの向き連動・高さ調整と逸脱表示の重複を解消 ([`952571c`](https://github.com/Ank-red/machirun-navigator/commit/952571c))
- 狭い画面でのボタンや案内文のはみ出しと操作ラベルを改善 ([`773de08`](https://github.com/Ank-red/machirun-navigator/commit/773de08))
- 情報画面の権利表記・案内リンク・折り返しと位置連携の入力確認および停止後消去を改善 ([`23c3f46`](https://github.com/Ank-red/machirun-navigator/commit/23c3f46))
- ウェブ版の自動更新と最新地図取得時の一時保存抑止に対応 ([`e4efa9e`](https://github.com/Ank-red/machirun-navigator/commit/e4efa9e))

## [1.0.0-pre.5] - 2026-12-22

### 🐛 修正

- 手動の地図更新で最新の道路データをすぐ取得できるよう改善 ([`c07b725`](https://github.com/Ank-red/machirun-navigator/commit/c07b725))
- 移動ログに速度と補正済みの向きを記録し、終了時の送信と案内表示を改善 ([`268e546`](https://github.com/Ank-red/machirun-navigator/commit/268e546))

## [1.0.0-pre.4] - 2026-12-22

### 🛠️ 変更・改善

- VR表示を地図と次の案内のみに見直し配置を選べるようにした ([`d662a3e`](https://github.com/Ank-red/machirun-navigator/commit/d662a3e))

## [1.0.0-pre.3] - 2026-12-21

### ✨ 追加

- 施設検索と複数手段の経路案内およびVR連携操作を追加 ([`8d9aeb9`](https://github.com/Ank-red/machirun-navigator/commit/8d9aeb9))
- デスクトップ版でVR空間に案内パネルを表示する仕組みを追加 ([`769ee11`](https://github.com/Ank-red/machirun-navigator/commit/769ee11))
- ウェブ版からデスクトップ版配布ページへの導線と同梱配信を追加 ([`6058a72`](https://github.com/Ank-red/machirun-navigator/commit/6058a72))

### 🛠️ 変更・改善

- 日本語フォントをアプリ同梱へ切り替え表示と通信設定を整理 ([`be9c83b`](https://github.com/Ank-red/machirun-navigator/commit/be9c83b))
- クラウド地図の自動読込とPWA対応および画面簡素化を実施 ([`9edd3f9`](https://github.com/Ank-red/machirun-navigator/commit/9edd3f9))

### 🐛 修正

- 施設検索で同名候補が並ぶとエラーになる不具合と地図方位ボタンの重なりを修正 ([`1f43c0c`](https://github.com/Ank-red/machirun-navigator/commit/1f43c0c))
- 狭幅画面での地図表示位置と経路選択時の自動案内・視点移動を改善 ([`59a0763`](https://github.com/Ank-red/machirun-navigator/commit/59a0763))

## [1.0.0-pre.1] - 2026-12-20

### ✨ 追加

- 公式ダウンロードと使い方ガイドの配布サイトを追加 ([`f473a21`](https://github.com/Ank-red/machirun-navigator/commit/f473a21))
- デスクトップ版の位置連携・フォルダ読込・任意の暗号化移動記録・自動更新を追加 ([`0aa8b9f`](https://github.com/Ank-red/machirun-navigator/commit/0aa8b9f))
- 町林市マップ・路線レイヤー閲覧アプリの初期構成を追加 ([`330577f`](https://github.com/Ank-red/machirun-navigator/commit/330577f))

### 🛠️ 変更・改善

- 共通地図基盤へ移行し背景タイル・配信元切替・背景画像の位置調整・経路案内に対応 ([`6246ad1`](https://github.com/Ank-red/machirun-navigator/commit/6246ad1))

### 🐛 修正

- 検索結果が表示されず押せない不具合とアイコン欠落を修正し開閉構造を改善 ([`6a0f10d`](https://github.com/Ank-red/machirun-navigator/commit/6a0f10d))
