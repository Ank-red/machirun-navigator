//! ソフトウェア自動更新（`tauri-plugin-updater`）サービス。
//!
//! 公式 GitHub Releases 配下の `latest.json` のみを厳格検証し、
//! `expected_version` 照合・二重実行防止・`download()` 完了後のバックグラウンド停止順・
//! バイト間隔進捗通知付きの更新適用を提供する。

use serde::{Deserialize, Serialize};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use tauri::{AppHandle, Emitter, Url};
use tauri_plugin_updater::UpdaterExt;

/// アップデートダウンロード進捗をフロントエンドへ通知するイベント名
pub const EVENT_UPDATE_PROGRESS: &str = "navigator://update-progress";

/// 更新取得先として許可するホスト名
const ALLOWED_GITHUB_HOST: &str = "github.com";

/// 更新取得先として許可するパス接頭辞（小文字比較）
const ALLOWED_RELEASES_PATH_PREFIX: &str = "/ank-red/machirun-navigator/releases/";

/// 全体サイズ不明時に進捗イベントを送出する最小バイト間隔（256 KiB）
const UNKNOWN_TOTAL_PROGRESS_INTERVAL_BYTES: u64 = 256 * 1024;

static INSTALL_IN_PROGRESS: AtomicBool = AtomicBool::new(false);

struct InstallLockGuard;

impl InstallLockGuard {
    fn acquire() -> Result<Self, String> {
        if INSTALL_IN_PROGRESS
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .is_err()
        {
            return Err("現在アップデートのダウンロード・適用を実行中です".to_string());
        }
        Ok(Self)
    }
}

impl Drop for InstallLockGuard {
    fn drop(&mut self) {
        INSTALL_IN_PROGRESS.store(false, Ordering::SeqCst);
    }
}

/// 自動更新チェックの結果情報
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheckInfo {
    /// 更新が利用可能かどうか
    pub available: bool,
    /// 現在のアプリバージョン
    pub current_version: String,
    /// 検出された新バージョン文字列
    pub version: Option<String>,
    /// リリースノート本文
    pub body: Option<String>,
    /// リリース公開日時
    pub date: Option<String>,
}

/// 自動更新ダウンロード進捗イベントのペイロード
#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProgressEvent {
    /// ダウンロード済みバイト数
    pub downloaded_bytes: u64,
    /// 全体バイト数（不明時は `None`）
    pub total_bytes: Option<u64>,
    /// 進捗率（0〜100）
    pub percent: u8,
}

/// 自動更新インストール実行後のクライアント側制御情報
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInstallResult {
    /// Windows NSIS passive では `false` を返し、プラグイン側終了に任せる
    pub should_relaunch: bool,
}

/// 現在の OS でインストール完了後にフロントエンド側の `relaunch()` が必要かを返す
pub const fn should_relaunch_after_install() -> bool {
    !cfg!(target_os = "windows")
}

/// バージョン比較用に前後の空白および先頭 `v` / `V` を除去する
pub fn normalize_version_str(raw: &str) -> &str {
    let trimmed = raw.trim();
    trimmed
        .strip_prefix('v')
        .or_else(|| trimmed.strip_prefix('V'))
        .unwrap_or(trimmed)
}

/// 承認済みバージョンと取得した更新バージョンが一致するか照合する
pub fn verify_expected_version(expected: &str, actual: &str) -> Result<(), String> {
    let norm_expected = normalize_version_str(expected);
    let norm_actual = normalize_version_str(actual);
    if norm_expected.is_empty() {
        return Err("適用対象バージョンの指定が空です".to_string());
    }
    if norm_expected != norm_actual {
        return Err(format!(
            "確認済みのバージョン (v{norm_expected}) と取得した更新バージョン (v{norm_actual}) が一致しません。再度更新を確認してください"
        ));
    }
    Ok(())
}

/// 不正な `%` エスケープを拒否しながら 1 パスのパーセントデコードを行う
fn decode_percent_strict(input: &str) -> Result<String, String> {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            if i + 2 >= bytes.len() {
                return Err("更新エンドポイント URL のエスケープが不正です".to_string());
            }
            let hi = (bytes[i + 1] as char)
                .to_digit(16)
                .ok_or_else(|| "更新エンドポイント URL のエスケープが不正です".to_string())?;
            let lo = (bytes[i + 2] as char)
                .to_digit(16)
                .ok_or_else(|| "更新エンドポイント URL のエスケープが不正です".to_string())?;
            out.push(((hi << 4) | lo) as u8);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out)
        .map_err(|_| "更新エンドポイント URL に不正な文字エンコーディングが含まれます".to_string())
}

fn contains_forbidden_path_tokens(raw: &str) -> bool {
    raw.contains("..") || raw.contains('\\') || raw.bytes().any(|b| b < 0x20 || b == 0x7f)
}

/// 指定エンドポイント URL をパース前に厳格検査し、公式リポジトリの `latest.json` のみ許可する
pub fn parse_allowed_update_url(endpoint: &str) -> Result<Url, String> {
    let trimmed = endpoint.trim();
    if contains_forbidden_path_tokens(trimmed) {
        return Err(
            "更新エンドポイント URL に禁止された文字または相対参照が含まれています".to_string(),
        );
    }
    let decoded = decode_percent_strict(trimmed)?;
    if contains_forbidden_path_tokens(&decoded) {
        return Err(
            "更新エンドポイント URL に禁止されたエスケープ参照が含まれています".to_string(),
        );
    }

    let url = Url::parse(trimmed).map_err(|e| format!("更新エンドポイント URL が不正です: {e}"))?;

    if url.scheme() != "https" {
        return Err("更新エンドポイントは HTTPS である必要があります".to_string());
    }

    if url.host_str() != Some(ALLOWED_GITHUB_HOST)
        || url.port().is_some()
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return Err("許可されていない更新ホストが指定されました".to_string());
    }

    if url.query().is_some() || url.fragment().is_some() {
        return Err(
            "更新エンドポイントに不要なクエリまたはフラグメントが含まれています".to_string(),
        );
    }

    let lower_path = url.path().to_ascii_lowercase();
    if !lower_path.starts_with(ALLOWED_RELEASES_PATH_PREFIX)
        || !lower_path.ends_with("/latest.json")
    {
        return Err(
            "公式リポジトリの latest.json 以外のエンドポイントは許可されていません".to_string(),
        );
    }

    Ok(url)
}

/// 指定したエンドポイントで最新アップデートの有無を確認する
pub async fn check_update_with_endpoint(
    app: AppHandle,
    endpoint: String,
) -> Result<UpdateCheckInfo, String> {
    let url = parse_allowed_update_url(&endpoint)?;
    let updater = app
        .updater_builder()
        .endpoints(vec![url])
        .map_err(|e| format!("アップデータ設定の構築に失敗しました: {e}"))?
        .build()
        .map_err(|e| format!("アップデータの初期化に失敗しました: {e}"))?;

    let current_version = app.package_info().version.to_string();
    let update = updater
        .check()
        .await
        .map_err(|e| format!("更新確認に失敗しました: {e}"))?;

    match update {
        Some(info) => Ok(UpdateCheckInfo {
            available: true,
            current_version,
            version: Some(info.version),
            body: info.body,
            date: info.date.map(|d| d.to_string()),
        }),
        None => Ok(UpdateCheckInfo {
            available: false,
            current_version,
            version: None,
            body: None,
            date: None,
        }),
    }
}

/// バックグラウンド停止後の更新インストール失敗メッセージを整形する
fn format_install_failure_error(err: impl std::fmt::Display) -> String {
    format!(
        "アップデートの適用に失敗しました（VR オーバーレイまたは OSC 共有受信を利用していた場合は再開してください）: {err}"
    )
}

/// 指定エンドポイントの更新を照合・ダウンロード完了後にバックグラウンド停止し適用する
pub async fn install_update_with_endpoint(
    app: AppHandle,
    endpoint: String,
    expected_version: String,
) -> Result<UpdateInstallResult, String> {
    let _guard = InstallLockGuard::acquire()?;
    let url = parse_allowed_update_url(&endpoint)?;
    let updater = app
        .updater_builder()
        .endpoints(vec![url])
        .map_err(|e| format!("アップデータ設定の構築に失敗しました: {e}"))?
        .build()
        .map_err(|e| format!("アップデータの初期化に失敗しました: {e}"))?;

    let Some(update) = updater
        .check()
        .await
        .map_err(|e| format!("更新情報の再取得に失敗しました: {e}"))?
    else {
        return Err("適用可能な更新が見つかりませんでした".to_string());
    };

    verify_expected_version(&expected_version, &update.version)?;

    let downloaded = Arc::new(AtomicU64::new(0));
    let total_seen = Arc::new(AtomicU64::new(0));
    let last_emitted_bytes = Arc::new(AtomicU64::new(0));

    let dl_progress = Arc::clone(&downloaded);
    let total_progress = Arc::clone(&total_seen);
    let emitted_progress = Arc::clone(&last_emitted_bytes);
    let progress_app = app.clone();

    let dl_finish = Arc::clone(&downloaded);
    let total_finish = Arc::clone(&total_seen);
    let finish_app = app.clone();

    let mut last_percent: Option<u8> = None;

    // ダウンロード失敗時に裏の VR / OSC 出力が停止したままにならないよう、先に全バイトを取得する
    let bytes = update
        .download(
            move |chunk_len, content_len| {
                let current = dl_progress
                    .fetch_add(chunk_len as u64, Ordering::SeqCst)
                    .saturating_add(chunk_len as u64);
                let valid_total = content_len.filter(|&t| t > 0);
                if let Some(total) = valid_total {
                    total_progress.store(total, Ordering::SeqCst);
                }

                let should_emit = if let Some(total) = valid_total {
                    let percent = (current.saturating_mul(100) / total).min(100) as u8;
                    if last_percent != Some(percent) {
                        last_percent = Some(percent);
                        Some(percent)
                    } else {
                        None
                    }
                } else {
                    let prev = emitted_progress.load(Ordering::SeqCst);
                    if prev == 0
                        || current.saturating_sub(prev) >= UNKNOWN_TOTAL_PROGRESS_INTERVAL_BYTES
                    {
                        emitted_progress.store(current, Ordering::SeqCst);
                        Some(0)
                    } else {
                        None
                    }
                };

                if let Some(percent) = should_emit {
                    let _ = progress_app.emit(
                        EVENT_UPDATE_PROGRESS,
                        UpdateProgressEvent {
                            downloaded_bytes: current,
                            total_bytes: valid_total,
                            percent,
                        },
                    );
                }
            },
            move || {
                let total = total_finish.load(Ordering::SeqCst);
                let final_bytes = dl_finish.load(Ordering::SeqCst).max(total);
                let _ = finish_app.emit(
                    EVENT_UPDATE_PROGRESS,
                    UpdateProgressEvent {
                        downloaded_bytes: final_bytes,
                        total_bytes: (total > 0).then_some(total),
                        percent: 100,
                    },
                );
            },
        )
        .await
        .map_err(|e| format!("アップデートのダウンロードに失敗しました: {e}"))?;

    super::stop_background_outputs_async().await;

    update
        .install(bytes)
        .map_err(format_install_failure_error)?;

    Ok(UpdateInstallResult {
        should_relaunch: should_relaunch_after_install(),
    })
}

#[cfg(test)]
mod tests {
    use super::{
        InstallLockGuard, parse_allowed_update_url, should_relaunch_after_install,
        verify_expected_version,
    };

    #[test]
    fn relaunch_policy_matches_target_os() {
        assert_eq!(
            should_relaunch_after_install(),
            !cfg!(target_os = "windows")
        );
    }

    #[test]
    fn allows_valid_stable_and_prerelease_urls() {
        assert!(
            parse_allowed_update_url(
                "https://github.com/Ank-red/machirun-navigator/releases/latest/download/latest.json"
            )
            .is_ok()
        );
        assert!(
            parse_allowed_update_url(
                "https://github.com/Ank-red/machirun-navigator/releases/download/v1.0.0-pre.1/latest.json"
            )
            .is_ok()
        );
    }

    #[test]
    fn rejects_traversal_encoded_chars_and_foreign_hosts() {
        assert!(
            parse_allowed_update_url(
                "https://github.com/Ank-red/machirun-navigator/releases/../../../evil/repo/releases/latest/download/latest.json"
            )
            .is_err()
        );
        assert!(
            parse_allowed_update_url(
                "https://github.com/Ank-red/machirun-navigator/releases/%2e%2e/evil/latest.json"
            )
            .is_err()
        );
        assert!(
            parse_allowed_update_url(
                "https://github.com/Ank-red/machirun-navigator/releases/download/v1.0.0%5cfoo/latest.json"
            )
            .is_err()
        );
        assert!(
            parse_allowed_update_url(
                "https://github.com/Ank-red/machirun-navigator/releases/download/v1%ZZ/latest.json"
            )
            .is_err()
        );
        assert!(
            parse_allowed_update_url(
                "http://github.com/Ank-red/machirun-navigator/releases/latest/download/latest.json"
            )
            .is_err()
        );
        assert!(
            parse_allowed_update_url(
                "https://github.com/Ank-red/machirun-driver/releases/latest/download/latest.json"
            )
            .is_err()
        );
    }

    #[test]
    fn verifies_expected_version_and_prevents_concurrent_install() {
        assert!(verify_expected_version("v1.2.3", "1.2.3").is_ok());
        assert!(verify_expected_version("1.2.3-pre.1", "v1.2.3-pre.1").is_ok());
        assert!(verify_expected_version("1.2.3", "2.0.0").is_err());
        assert!(verify_expected_version("", "1.2.3").is_err());

        let guard = InstallLockGuard::acquire().expect("first lock succeeds");
        assert!(InstallLockGuard::acquire().is_err());
        drop(guard);
        assert!(InstallLockGuard::acquire().is_ok());
    }

    #[test]
    fn formats_install_failure_with_resume_guidance() {
        let msg = super::format_install_failure_error("installer exited with code 1");
        assert!(msg.contains("アップデートの適用に失敗しました"));
        assert!(msg.contains("再開してください"));
        assert!(msg.contains("installer exited with code 1"));
    }
}
