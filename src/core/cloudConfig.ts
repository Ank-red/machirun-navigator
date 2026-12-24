/** クラウド地図カタログ・テレメトリ API・公式案内ページの接続先定数 */

/** クラウド地図カタログの取得 URL（環境変数 `VITE_MAP_CATALOG_URL` で上書き可） */
export const CLOUD_MAP_CATALOG_URL =
  import.meta.env.VITE_MAP_CATALOG_URL?.trim() ||
  "https://maps.machirun.ank.red/catalog.json";

/** 匿名移動ログの送信先 HTTPS エンドポイント URL */
export const CLOUD_TELEMETRY_ENDPOINT_URL =
  "https://maps.machirun.ank.red/v1/telemetry";

/** 匿名移動ログ暗号化用の公開鍵取得 HTTPS エンドポイント URL */
export const CLOUD_TELEMETRY_PUBKEY_URL =
  "https://maps.machirun.ank.red/v1/telemetry/public-key";

/** Machirun 乗客向けポータル URL */
export const MACHIRUN_PASSENGER_PORTAL_URL = "https://machirun.ank.red";

/** Machirun Navigator デスクトップ版配布ページ URL */
export const MACHIRUN_DOWNLOAD_SITE_URL =
  "https://machirun.ank.red/download/navigator/";
