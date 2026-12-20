//! ローカル地図フォルダの安全読込サービス。
//!
//! パストラバーサル・シンボリックリンク・許可外拡張子・サイズ上限超過を厳格拒否し、
//! 指定されたルートフォルダ配下の `manifest.json` / GeoJSON / オルソ画像のみを読み込む。

use crate::error::AppError;
use crate::models::local_map::{LocalMapImageAsset, LocalMapManifestResult, LocalMapTextAsset};
use std::fs;
use std::path::{Component, Path, PathBuf};

/// 単一 JSON / GeoJSON ファイルの最大サイズ（32 MiB）
pub const MAX_MAP_JSON_BYTES: u64 = 32 * 1024 * 1024;

/// 単一背景画像ファイルの最大サイズ（24 MiB）
pub const MAX_MAP_IMAGE_BYTES: u64 = 24 * 1024 * 1024;

/// フォルダ直下走査の最大ファイル一覧件数
const MAX_LISTED_FILES: usize = 200;

/// ベース64変換テーブル（外部クレートを増やさないための標準実装）
const BASE64_TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/// ネイティブのフォルダ選択ダイアログを開き、選択されたパスを返す
pub fn pick_local_map_folder() -> Option<String> {
    rfd::FileDialog::new()
        .set_title("ローカル地図フォルダを選択（manifest.json を含むフォルダ）")
        .pick_folder()
        .map(|p| p.to_string_lossy().into_owned())
}

/// ルートフォルダ内の `manifest.json` を安全に読み込む
pub fn read_local_map_manifest(folder_path: &str) -> Result<LocalMapManifestResult, AppError> {
    let root = validate_root_folder(folder_path)?;
    let manifest_bytes =
        read_safe_child_bytes(&root, "manifest.json", MAX_MAP_JSON_BYTES, &["json"])?;
    let manifest_json = String::from_utf8(manifest_bytes)
        .map_err(|_| AppError::Io("manifest.json が有効な UTF-8 ではありません".to_string()))?;

    let mut json_files = Vec::new();
    let entries = fs::read_dir(&root)
        .map_err(|e| AppError::Io(format!("地図フォルダの一覧取得に失敗しました: {e}")))?;
    for entry in entries.flatten() {
        if json_files.len() >= MAX_LISTED_FILES {
            break;
        }
        let path = entry.path();
        if let Ok(meta) = fs::symlink_metadata(&path)
            && meta.file_type().is_file()
            && !meta.file_type().is_symlink()
            && let Some(ext) = path.extension().and_then(|s| s.to_str())
            && (ext.eq_ignore_ascii_case("json") || ext.eq_ignore_ascii_case("geojson"))
            && let Some(name) = path.file_name().and_then(|s| s.to_str())
            && !name.eq_ignore_ascii_case("manifest.json")
        {
            json_files.push(name.to_string());
        }
    }
    json_files.sort();

    Ok(LocalMapManifestResult {
        folder_path: root.to_string_lossy().into_owned(),
        manifest_json,
        json_files,
    })
}

/// ルートフォルダ配下の GeoJSON / JSON ファイルを安全に読み込む
pub fn read_local_map_text(
    folder_path: &str,
    relative_path: &str,
) -> Result<LocalMapTextAsset, AppError> {
    let root = validate_root_folder(folder_path)?;
    let normalized = normalize_relative_path(relative_path)?;
    let bytes =
        read_safe_child_bytes(&root, &normalized, MAX_MAP_JSON_BYTES, &["json", "geojson"])?;
    let size_bytes = bytes.len() as u64;
    let content = String::from_utf8(bytes)
        .map_err(|_| AppError::Io(format!("{normalized} が有効な UTF-8 ではありません")))?;
    Ok(LocalMapTextAsset {
        relative_path: normalized,
        content,
        size_bytes,
    })
}

/// ルートフォルダ配下のラスター画像を安全に読み込み、Base64 `data:image/` URL として返す
pub fn read_local_map_image(
    folder_path: &str,
    relative_path: &str,
) -> Result<LocalMapImageAsset, AppError> {
    let root = validate_root_folder(folder_path)?;
    let normalized = normalize_relative_path(relative_path)?;
    let bytes = read_safe_child_bytes(
        &root,
        &normalized,
        MAX_MAP_IMAGE_BYTES,
        &["png", "jpg", "jpeg", "webp", "avif", "gif"],
    )?;
    let mime = image_mime_from_path(&normalized)?;
    let size_bytes = bytes.len() as u64;
    let encoded = encode_base64(&bytes);
    Ok(LocalMapImageAsset {
        relative_path: normalized,
        data_url: format!("data:{mime};base64,{encoded}"),
        size_bytes,
    })
}

/// ルートフォルダが実在ディレクトリかつシンボリックリンクでないことを検証し正規化する
fn validate_root_folder(folder_path: &str) -> Result<PathBuf, AppError> {
    let trimmed = folder_path.trim();
    if trimmed.is_empty() || trimmed.contains('\0') {
        return Err(AppError::InvalidConfig(
            "地図フォルダパスが空または不正です".to_string(),
        ));
    }
    let path = PathBuf::from(trimmed);
    let meta = fs::symlink_metadata(&path)
        .map_err(|e| AppError::Io(format!("地図フォルダを確認できませんでした: {e}")))?;
    if meta.file_type().is_symlink() {
        return Err(AppError::InvalidConfig(
            "シンボリックリンクの地図フォルダは許可されていません".to_string(),
        ));
    }
    if !meta.file_type().is_dir() {
        return Err(AppError::InvalidConfig(
            "指定されたパスはディレクトリではありません".to_string(),
        ));
    }
    fs::canonicalize(&path)
        .map_err(|e| AppError::Io(format!("地図フォルダの正規化に失敗しました: {e}")))
}

/// 相対パスからトラバーサル・バックスラッシュ・制御文字・絶対パスを排除して正規化する
pub fn normalize_relative_path(raw: &str) -> Result<String, AppError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(AppError::InvalidConfig(
            "相対ファイルパスが空です".to_string(),
        ));
    }
    if trimmed.bytes().any(|b| b < 0x20 || b == 0x7f) {
        return Err(AppError::InvalidConfig(
            "相対ファイルパスに制御文字が含まれています".to_string(),
        ));
    }
    if trimmed.contains('\\') || trimmed.starts_with('/') || trimmed.contains(':') {
        return Err(AppError::InvalidConfig(format!(
            "許可されない相対ファイルパス形式です: {trimmed}"
        )));
    }

    let mut clean_parts = Vec::new();
    for comp in Path::new(trimmed).components() {
        match comp {
            Component::Normal(part) => {
                let s = part
                    .to_str()
                    .ok_or_else(|| AppError::InvalidConfig("不正な UTF-8 パスです".to_string()))?;
                if s.is_empty() || s == "." || s == ".." {
                    return Err(AppError::InvalidConfig(
                        "不正なパス要素が含まれています".to_string(),
                    ));
                }
                clean_parts.push(s);
            }
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return Err(AppError::InvalidConfig(format!(
                    "パストラバーサルが検出されました: {trimmed}"
                )));
            }
        }
    }

    if clean_parts.is_empty() {
        return Err(AppError::InvalidConfig(
            "相対ファイルパスが有効なファイルを指していません".to_string(),
        ));
    }

    Ok(clean_parts.join("/"))
}

/// ルート配下の子ファイルを全階層シンボリックリンク拒否・サイズ上限・拡張子検証付きで読む
fn read_safe_child_bytes(
    canonical_root: &Path,
    normalized_rel: &str,
    max_bytes: u64,
    allowed_exts: &[&str],
) -> Result<Vec<u8>, AppError> {
    let ext = Path::new(normalized_rel)
        .extension()
        .and_then(|s| s.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    if !allowed_exts.contains(&ext.as_str()) {
        return Err(AppError::InvalidConfig(format!(
            "許可されないファイル拡張子です: {normalized_rel}"
        )));
    }

    let mut cursor = canonical_root.to_path_buf();
    let segments: Vec<&str> = normalized_rel.split('/').collect();
    for (idx, seg) in segments.iter().enumerate() {
        cursor.push(seg);
        let meta = fs::symlink_metadata(&cursor).map_err(|e| {
            AppError::Io(format!(
                "ファイル '{normalized_rel}' の確認に失敗しました: {e}"
            ))
        })?;
        if meta.file_type().is_symlink() {
            return Err(AppError::InvalidConfig(format!(
                "シンボリックリンクは読み込めません: {normalized_rel}"
            )));
        }
        let is_last = idx + 1 == segments.len();
        if is_last {
            if !meta.file_type().is_file() {
                return Err(AppError::InvalidConfig(format!(
                    "対象が通常ファイルではありません: {normalized_rel}"
                )));
            }
            if meta.len() > max_bytes {
                return Err(AppError::InvalidConfig(format!(
                    "ファイルサイズが上限（{max_bytes} バイト）を超えています: {normalized_rel}"
                )));
            }
        } else if !meta.file_type().is_dir() {
            return Err(AppError::InvalidConfig(format!(
                "中間パスがディレクトリではありません: {normalized_rel}"
            )));
        }
    }

    let canonical_target = fs::canonicalize(&cursor)
        .map_err(|e| AppError::Io(format!("パス正規化に失敗しました: {e}")))?;
    if !canonical_target.starts_with(canonical_root) {
        return Err(AppError::InvalidConfig(format!(
            "ルートフォルダ外のパスは読み込めません: {normalized_rel}"
        )));
    }

    let bytes = fs::read(&canonical_target)
        .map_err(|e| AppError::Io(format!("ファイル読込に失敗しました: {e}")))?;
    if (bytes.len() as u64) > max_bytes {
        return Err(AppError::InvalidConfig(format!(
            "読込後のファイルサイズが上限を超えています: {normalized_rel}"
        )));
    }
    Ok(bytes)
}

fn image_mime_from_path(path: &str) -> Result<&'static str, AppError> {
    let ext = Path::new(path)
        .extension()
        .and_then(|s| s.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    match ext.as_str() {
        "png" => Ok("image/png"),
        "jpg" | "jpeg" => Ok("image/jpeg"),
        "webp" => Ok("image/webp"),
        "avif" => Ok("image/avif"),
        "gif" => Ok("image/gif"),
        _ => Err(AppError::InvalidConfig("未対応の画像形式です".to_string())),
    }
}

fn encode_base64(input: &[u8]) -> String {
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = chunk.get(1).copied().unwrap_or(0) as u32;
        let b2 = chunk.get(2).copied().unwrap_or(0) as u32;
        let n = (b0 << 16) | (b1 << 8) | b2;
        out.push(BASE64_TABLE[((n >> 18) & 0x3f) as usize] as char);
        out.push(BASE64_TABLE[((n >> 12) & 0x3f) as usize] as char);
        if chunk.len() > 1 {
            out.push(BASE64_TABLE[((n >> 6) & 0x3f) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(BASE64_TABLE[(n & 0x3f) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn create_temp_dir(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("clock")
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("machirun-nav-test-{label}-{nanos}"));
        fs::create_dir_all(&dir).expect("mkdir");
        dir
    }

    #[test]
    fn rejects_path_traversal_and_invalid_extensions() {
        for bad in [
            "../secret.json",
            "layers/../../etc/passwd",
            "/etc/passwd",
            "layers\\road.json",
            "C:/windows/system32/a.json",
            "bad\0.json",
            "",
        ] {
            assert!(
                normalize_relative_path(bad).is_err(),
                "不正パス '{bad}' は拒否されるべき"
            );
        }

        let dir = create_temp_dir("ext");
        fs::write(dir.join("note.txt"), "hello").expect("write");
        let root_str = dir.to_string_lossy().into_owned();
        assert!(read_local_map_text(&root_str, "note.txt").is_err());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn reads_valid_manifest_and_layer_within_root() {
        let dir = create_temp_dir("valid");
        fs::create_dir_all(dir.join("layers")).expect("mkdir layers");
        fs::write(
            dir.join("manifest.json"),
            r#"{"schemaVersion":2,"generatedAt":"2026-01-01T00:00:00Z","layers":[]}"#,
        )
        .expect("write manifest");
        fs::write(
            dir.join("layers/road.geojson"),
            r#"{"type":"FeatureCollection","features":[]}"#,
        )
        .expect("write layer");

        let root_str = dir.to_string_lossy().into_owned();
        let manifest = read_local_map_manifest(&root_str).expect("manifest");
        assert!(manifest.manifest_json.contains("\"schemaVersion\":2"));

        let layer = read_local_map_text(&root_str, "layers/road.geojson").expect("layer");
        assert_eq!(layer.relative_path, "layers/road.geojson");
        assert!(layer.size_bytes > 0);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn rejects_oversized_file() {
        let dir = create_temp_dir("size");
        let path = dir.join("big.json");
        fs::write(&path, vec![b' '; 128]).expect("write");
        let canonical = fs::canonicalize(&dir).expect("canon");
        let res = read_safe_child_bytes(&canonical, "big.json", 64, &["json"]);
        assert!(res.is_err());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn encodes_base64_correctly() {
        assert_eq!(encode_base64(b"Man"), "TWFu");
        assert_eq!(encode_base64(b"Ma"), "TWE=");
        assert_eq!(encode_base64(b"M"), "TQ==");
    }
}
