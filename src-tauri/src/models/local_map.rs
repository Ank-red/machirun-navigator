//! ローカル地図フォルダ読込の入出力データ構造。

use serde::{Deserialize, Serialize};

/// ローカル地図フォルダ内の `manifest.json` 読込結果
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalMapManifestResult {
    /// 選択・検証された地図ルートフォルダの絶対パス
    pub folder_path: String,
    /// `manifest.json` の UTF-8 テキスト本文
    pub manifest_json: String,
    /// フォルダ直下に存在する JSON ファイル一覧（参考メタ）
    pub json_files: Vec<String>,
}

/// ローカル地図フォルダ内の単一テキスト（GeoJSON / JSON）読込結果
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalMapTextAsset {
    /// 検証済み相対パス
    pub relative_path: String,
    /// UTF-8 本文
    pub content: String,
    /// バイトサイズ
    pub size_bytes: u64,
}

/// ローカル地図フォルダ内の単一画像読込結果
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalMapImageAsset {
    /// 検証済み相対パス
    pub relative_path: String,
    /// ブラウザ表示用 Base64 data URL
    pub data_url: String,
    /// バイトサイズ
    pub size_bytes: u64,
}
