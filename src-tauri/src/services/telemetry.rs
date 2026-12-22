//! オプトイン式 E2EE 移動ログ封筒の書き出し／HTTPS Drop Box 送信サービス。
//!
//! 暗号化封筒（`EncryptedTelemetryEnvelope`）の形式検証およびサイズ上限検査を行い、
//! 送信先 URL は HTTPS かつ非ローカル・非プライベート宛先のみを許可する。

use crate::error::AppError;
use serde_json::Value;
use std::fs;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};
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
    let trimmed_host = ensure_non_local_host(host)?;
    let ip_candidate = trimmed_host.trim_matches(|c| c == '[' || c == ']');
    if let Ok(ip) = ip_candidate.parse::<IpAddr>()
        && is_non_public_ip(ip)
    {
        return Err(AppError::InvalidConfig(
            "プライベートまたはループバック IP への送信は許可されていません".to_string(),
        ));
    }
    Ok(url)
}

/// URL のホスト名・ポートを事前 DNS 解決し、全宛先がパブリック IP であることを検証する
pub async fn resolve_and_verify_public_addrs(
    url: &Url,
) -> Result<(String, Vec<SocketAddr>), AppError> {
    let host = url
        .host_str()
        .ok_or_else(|| AppError::InvalidConfig("送信先ホストが空です".to_string()))?;
    let trimmed_host = ensure_non_local_host(host)?;
    let port = url
        .port_or_known_default()
        .ok_or_else(|| AppError::InvalidConfig("送信先ポートを特定できません".to_string()))?;
    let ip_candidate = trimmed_host.trim_matches(|c| c == '[' || c == ']');
    let resolved: Vec<SocketAddr> = if let Ok(ip) = ip_candidate.parse::<IpAddr>() {
        vec![SocketAddr::new(ip, port)]
    } else {
        tokio::net::lookup_host((host, port))
            .await
            .map_err(|e| {
                AppError::InvalidConfig(format!("送信先ホストの DNS 解決に失敗しました: {e}"))
            })?
            .collect()
    };
    let verified = verify_public_socket_addrs(&resolved)?;
    Ok((host.to_string(), verified))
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
    let (host, addrs) = resolve_and_verify_public_addrs(&url).await?;
    let client = build_pinned_http_client(&host, &addrs)?;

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

/// ホスト名を正規化し、ローカルホスト表記を拒否する
fn ensure_non_local_host(host: &str) -> Result<String, AppError> {
    let lower_host = host.to_ascii_lowercase();
    let trimmed_host = lower_host.trim_end_matches('.');
    if trimmed_host == "localhost"
        || trimmed_host.ends_with(".localhost")
        || trimmed_host.ends_with(".local")
    {
        return Err(AppError::InvalidConfig(
            "ローカルホストへの移動ログ送信は許可されていません".to_string(),
        ));
    }
    Ok(trimmed_host.to_string())
}

/// 解決済み宛先が 1 件以上存在し、すべてパブリック IP であることを検証する
fn verify_public_socket_addrs(addrs: &[SocketAddr]) -> Result<Vec<SocketAddr>, AppError> {
    if addrs.is_empty() {
        return Err(AppError::InvalidConfig(
            "送信先ホストのアドレスを解決できませんでした".to_string(),
        ));
    }
    if addrs.iter().any(|addr| is_non_public_ip(addr.ip())) {
        return Err(AppError::InvalidConfig(
            "送信先ホストが非パブリック IP アドレスへ解決されたため送信を拒否しました".to_string(),
        ));
    }
    Ok(addrs.to_vec())
}

/// 検証済み宛先アドレスへピン留めした HTTPS 専用・リダイレクト無効クライアントを構築する
fn build_pinned_http_client(host: &str, addrs: &[SocketAddr]) -> Result<reqwest::Client, AppError> {
    let verified = verify_public_socket_addrs(addrs)?;
    let builder = reqwest::Client::builder()
        .https_only(true)
        .redirect(reqwest::redirect::Policy::none())
        .timeout(POST_TIMEOUT);
    let is_ip_literal = host
        .trim_end_matches('.')
        .trim_matches(|c| c == '[' || c == ']')
        .parse::<IpAddr>()
        .is_ok();
    let builder = if is_ip_literal {
        builder
    } else {
        builder.resolve_to_addrs(host, &verified)
    };
    builder
        .build()
        .map_err(|e| AppError::Telemetry(format!("HTTP クライアント初期化失敗: {e}")))
}

/// 送信先として拒否すべき非パブリック IP アドレスかを判定する
fn is_non_public_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => is_non_public_ipv4(v4),
        IpAddr::V6(v6) => is_non_public_ipv6(v6),
    }
}

fn is_non_public_ipv4(v4: Ipv4Addr) -> bool {
    let octets = v4.octets();
    v4.is_loopback()
        || v4.is_private()
        || v4.is_link_local()
        || v4.is_unspecified()
        || v4.is_broadcast()
        || v4.is_multicast()
        || v4.is_documentation()
        || octets[0] == 0
        || (octets[0] == 100 && (64..=127).contains(&octets[1]))
        || (octets[0] == 192 && octets[1] == 0 && octets[2] == 0)
        || (octets[0] == 192 && octets[1] == 88 && octets[2] == 99)
        || (octets[0] == 198 && (octets[1] == 18 || octets[1] == 19))
        || octets[0] >= 240
}

fn is_non_public_ipv6(v6: Ipv6Addr) -> bool {
    if let Some(v4) = v6.to_ipv4_mapped() {
        return is_non_public_ipv4(v4);
    }
    let segments = v6.segments();
    let is_ipv4_compatible = segments[..6].iter().all(|&s| s == 0);
    let is_non_public_6to4 = segments[0] == 0x2002 && {
        let embedded = Ipv4Addr::from(((u32::from(segments[1])) << 16) | u32::from(segments[2]));
        is_non_public_ipv4(embedded)
    };
    let is_nat64_non_public = segments[0] == 0x0064
        && segments[1] == 0xff9b
        && segments[2..6].iter().all(|&s| s == 0)
        && {
            let embedded =
                Ipv4Addr::from(((u32::from(segments[6])) << 16) | u32::from(segments[7]));
            is_non_public_ipv4(embedded)
        };
    let is_nat64_local_use =
        segments[0] == 0x0064 && segments[1] == 0xff9b && segments[2] == 0x0001;
    let is_discard_only = segments[0] == 0x0100 && segments[1..4].iter().all(|&s| s == 0);
    let is_teredo = segments[0] == 0x2001 && segments[1] == 0x0000;
    let is_documentation = segments[0] == 0x2001 && segments[1] == 0x0db8;

    v6.is_loopback()
        || v6.is_unspecified()
        || v6.is_multicast()
        || (segments[0] & 0xfe00) == 0xfc00
        || (segments[0] & 0xffc0) == 0xfe80
        || (segments[0] & 0xffc0) == 0xfec0
        || is_ipv4_compatible
        || is_non_public_6to4
        || is_nat64_non_public
        || is_nat64_local_use
        || is_discard_only
        || is_teredo
        || is_documentation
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
            "https://localhost./ingest",
            "https://sub.localhost/ingest",
            "https://device.local./ingest",
            "https://127.0.0.1/ingest",
            "https://127.1/ingest",
            "https://100.64.0.1/ingest",
            "https://169.254.169.254/latest/meta-data",
            "https://192.168.1.5/ingest",
            "https://[::1]/ingest",
            "https://[::ffff:127.0.0.1]/ingest",
            "https://[::ffff:169.254.169.254]/ingest",
            "https://user:pass@dropbox.example.org/ingest",
            "https://dropbox.example.org/ingest#frag",
        ] {
            assert!(
                validate_dropbox_url(bad).is_err(),
                "不正送信先 '{bad}' は拒否されるべき"
            );
        }
    }

    #[test]
    fn classifies_non_public_and_public_ips_accurately() {
        for blocked in [
            "0.0.0.0",
            "0.10.20.30",
            "10.0.0.1",
            "100.64.0.1",
            "100.127.255.254",
            "127.0.0.1",
            "169.254.169.254",
            "172.16.0.1",
            "192.0.0.1",
            "192.0.2.1",
            "192.88.99.1",
            "192.168.1.1",
            "198.18.0.1",
            "198.19.255.254",
            "198.51.100.1",
            "203.0.113.1",
            "224.0.0.1",
            "240.0.0.1",
            "255.255.255.255",
            "::",
            "::1",
            "::127.0.0.1",
            "::93.184.216.34",
            "::ffff:127.0.0.1",
            "::ffff:169.254.169.254",
            "::ffff:10.0.0.1",
            "::ffff:100.64.0.1",
            "::ffff:192.168.1.1",
            "fc00::1",
            "fd12:3456:789a::1",
            "fe80::1",
            "febf::1",
            "fec0::1",
            "ff02::1",
            "100::1",
            "2001::1",
            "2001:db8::1",
            "2002:7f00:1::1",
            "64:ff9b::127.0.0.1",
            "64:ff9b:1::1",
        ] {
            let ip: IpAddr = blocked.parse().expect("valid ip literal");
            assert!(
                is_non_public_ip(ip),
                "非パブリック IP '{blocked}' は拒否されるべき"
            );
        }

        for allowed in [
            "1.1.1.1",
            "8.8.8.8",
            "93.184.216.34",
            "100.63.255.254",
            "100.128.0.1",
            "2606:2800:220:1:248:1893:25c8:1946",
            "::ffff:93.184.216.34",
        ] {
            let ip: IpAddr = allowed.parse().expect("valid ip literal");
            assert!(
                !is_non_public_ip(ip),
                "パブリック IP '{allowed}' は許可されるべき"
            );
        }
    }

    #[test]
    fn verifies_socket_addrs_and_builds_pinned_client() {
        let public_v4: SocketAddr = "93.184.216.34:443".parse().expect("public v4");
        let public_v4_alt: SocketAddr = "1.1.1.1:443".parse().expect("public v4 alt");
        let private_v4: SocketAddr = "127.0.0.1:443".parse().expect("private v4");
        let mapped_meta: SocketAddr = "[::ffff:169.254.169.254]:443".parse().expect("mapped meta");

        assert!(verify_public_socket_addrs(&[]).is_err());
        assert!(verify_public_socket_addrs(&[public_v4, private_v4]).is_err());
        assert!(verify_public_socket_addrs(&[public_v4, mapped_meta]).is_err());
        assert_eq!(
            verify_public_socket_addrs(&[public_v4, public_v4_alt]).expect("all public"),
            vec![public_v4, public_v4_alt]
        );

        assert!(build_pinned_http_client("dropbox.example.org", &[]).is_err());
        assert!(build_pinned_http_client("dropbox.example.org", &[public_v4, private_v4]).is_err());
        assert!(build_pinned_http_client("dropbox.example.org", &[public_v4]).is_ok());
        assert!(build_pinned_http_client("93.184.216.34", &[public_v4]).is_ok());
    }

    #[tokio::test]
    async fn rejects_local_dns_resolution() {
        for local_url in [
            "https://localhost/ingest",
            "https://127.0.0.1/ingest",
            "https://[::ffff:169.254.169.254]/ingest",
        ] {
            let url = Url::parse(local_url).expect("valid url");
            assert!(
                resolve_and_verify_public_addrs(&url).await.is_err(),
                "ローカル宛先 '{local_url}' の解決結果は拒否されるべき"
            );
        }
    }
}
