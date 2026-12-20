//! オプトイン式 E2EE 移動ログ封筒の書き出し／HTTPS Drop Box 送信サービス。
//!
//! 暗号化封筒（`EncryptedTelemetryEnvelope`）の形式検証およびサイズ上限検査を行い、
//! 送信先 URL は HTTPS かつ非ローカル・非プライベート宛先のみを許可する。

use crate::error::AppError;
use serde_json::Value;
use std::fs;
use std::net::IpAddr;
use std::time::Duration;
use tauri::Url;

/// 暗号化封筒 JSON の最大許容バイト数（2 MiB）
pub const MAX_ENVELOPE_BYTES: usize = 2 * 1024 * 1024;

/// 対応する暗号方式識別子
const EXPECTED_ALGORITHM: &str = "ECDH-P256-HKDF-SHA256-AES-256-GCM";

/// HTTP POST タイムアウト
const POST_TIMEOUT: Duration = Duration::from_secs(10);

/// 封筒 JSON のスキーマ・暗号方式・サイズ上限を検証する
pub fn validate_envelope_json(raw_json: &str) -> Result<(), AppError> {
    if raw_json.len() > MAX_ENVELOPE_BYTES {
        return Err(AppError::Telemetry(
            "移動ログ封筒のサイズが上限（2 MiB）を超えています".to_string(),
        ));
    }
    let parsed: Value = serde_json::from_str(raw_json)
        .map_err(|e| AppError::Telemetry(format!("移動ログ封筒 JSON が不正です: {e}")))?;
    let Some(obj) = parsed.as_object() else {
        return Err(AppError::Telemetry(
            "移動ログ封筒は JSON オブジェクトである必要があります".to_string(),
        ));
    };
    if obj.get("schemaVersion").and_then(Value::as_u64) != Some(1) {
        return Err(AppError::Telemetry(
            "未対応の移動ログ封筒スキーマ版です".to_string(),
        ));
    }
    if obj.get("algorithm").and_then(Value::as_str) != Some(EXPECTED_ALGORITHM) {
        return Err(AppError::Telemetry(
            "未対応の移動ログ暗号方式です".to_string(),
        ));
    }
    for required in [
        "keyId",
        "ephemeralPublicKeyBase64Url",
        "saltBase64Url",
        "ivBase64Url",
        "ciphertextBase64Url",
    ] {
        let valid = obj
            .get(required)
            .and_then(Value::as_str)
            .is_some_and(|s| !s.is_empty());
        if !valid {
            return Err(AppError::Telemetry(format!(
                "移動ログ封筒に必須フィールド '{required}' が不足しています"
            )));
        }
    }
    Ok(())
}

/// HTTPS Drop Box エンドポイント URL を厳格検証する（内部ネットワーク送信を拒否）
pub fn validate_dropbox_url(raw_url: &str) -> Result<Url, AppError> {
    let trimmed = raw_url.trim();
    let url = Url::parse(trimmed)
        .map_err(|e| AppError::InvalidConfig(format!("送信先 URL が不正です: {e}")))?;
    if url.scheme() != "https" {
        return Err(AppError::InvalidConfig(
            "送信先 URL は HTTPS のみ指定できます".to_string(),
        ));
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err(AppError::InvalidConfig(
            "送信先 URL に認証情報を含めることはできません".to_string(),
        ));
    }
    if url.fragment().is_some() {
        return Err(AppError::InvalidConfig(
            "送信先 URL にフラグメントは指定できません".to_string(),
        ));
    }
    let host = url
        .host_str()
        .ok_or_else(|| AppError::InvalidConfig("送信先ホストが空です".to_string()))?;
    let lower_host = host.to_ascii_lowercase();
    if lower_host == "localhost"
        || lower_host.ends_with(".localhost")
        || lower_host.ends_with(".local")
    {
        return Err(AppError::InvalidConfig(
            "ローカルホストへの移動ログ送信は許可されていません".to_string(),
        ));
    }
    let ip_candidate = lower_host.trim_matches(|c| c == '[' || c == ']');
    if let Ok(ip) = ip_candidate.parse::<IpAddr>()
        && is_non_public_ip(ip)
    {
        return Err(AppError::InvalidConfig(
            "プライベートまたはループバック IP への送信は許可されていません".to_string(),
        ));
    }
    Ok(url)
}

/// 暗号化済み移動ログ封筒を保存ダイアログでローカルファイルへ書き出す
pub fn save_telemetry_envelope_dialog(envelope_json: &str) -> Result<Option<String>, AppError> {
    validate_envelope_json(envelope_json)?;
    let Some(path) = rfd::FileDialog::new()
        .set_title("暗号化済み移動ログ封筒を保存")
        .add_filter("JSON 封筒", &["json"])
        .set_file_name("machirun-telemetry-envelope.json")
        .save_file()
    else {
        return Ok(None);
    };
    fs::write(&path, envelope_json.as_bytes())
        .map_err(|e| AppError::Telemetry(format!("封筒ファイルの書き出しに失敗しました: {e}")))?;
    Ok(Some(path.to_string_lossy().into_owned()))
}

/// 暗号化済み移動ログ封筒を指定 HTTPS Drop Box URL へ POST 送信する
pub async fn post_telemetry_envelope(
    endpoint_url: &str,
    envelope_json: &str,
) -> Result<u16, AppError> {
    validate_envelope_json(envelope_json)?;
    let url = validate_dropbox_url(endpoint_url)?;
    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(POST_TIMEOUT)
        .build()
        .map_err(|e| AppError::Telemetry(format!("HTTP クライアント初期化失敗: {e}")))?;

    let resp = client
        .post(url)
        .header("Content-Type", "application/json")
        .body(envelope_json.to_owned())
        .send()
        .await
        .map_err(|e| AppError::Telemetry(format!("移動ログ封筒の送信に失敗しました: {e}")))?;

    let status = resp.status().as_u16();
    if !resp.status().is_success() {
        return Err(AppError::Telemetry(format!(
            "送信先サーバーがエラー応答を返しました (HTTP {status})"
        )));
    }
    Ok(status)
}

fn is_non_public_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => {
            v4.is_loopback()
                || v4.is_private()
                || v4.is_link_local()
                || v4.is_unspecified()
                || v4.is_broadcast()
                || v4.is_multicast()
                || (v4.octets()[0] == 100 && (64..=127).contains(&v4.octets()[1]))
        }
        IpAddr::V6(v6) => {
            v6.is_loopback()
                || v6.is_unspecified()
                || v6.is_multicast()
                || (v6.segments()[0] & 0xfe00) == 0xfc00
                || (v6.segments()[0] & 0xffc0) == 0xfe80
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_envelope() -> String {
        r#"{
            "schemaVersion": 1,
            "algorithm": "ECDH-P256-HKDF-SHA256-AES-256-GCM",
            "keyId": "k1",
            "ephemeralPublicKeyBase64Url": "BA",
            "saltBase64Url": "AA",
            "ivBase64Url": "BB",
            "ciphertextBase64Url": "CC",
            "createdAtBucket": 1700000000000
        }"#
        .to_string()
    }

    #[test]
    fn validates_envelope_structure_and_rejects_bad_algorithm() {
        assert!(validate_envelope_json(&sample_envelope()).is_ok());
        assert!(validate_envelope_json(r#"{"schemaVersion":1,"algorithm":"none"}"#).is_err());
    }

    #[test]
    fn rejects_non_https_and_private_dropbox_urls() {
        assert!(validate_dropbox_url("https://dropbox.example.org/ingest").is_ok());
        for bad in [
            "http://dropbox.example.org/ingest",
            "https://localhost/ingest",
            "https://127.0.0.1/ingest",
            "https://192.168.1.5/ingest",
            "https://[::1]/ingest",
            "https://user:pass@dropbox.example.org/ingest",
        ] {
            assert!(
                validate_dropbox_url(bad).is_err(),
                "不正送信先 '{bad}' は拒否されるべき"
            );
        }
    }
}
