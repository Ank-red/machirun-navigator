//! アプリ共通のエラー型。
//!
//! フロントエンドへはプレーンなメッセージ文字列としてシリアライズする。

use serde::{Serialize, Serializer};
use std::fmt;

/// Tauri コマンドからフロントエンドへ返すアプリ共通エラー
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum AppError {
    /// 設定値・入力値の検証エラー
    InvalidConfig(String),
    /// ローカル地図・ファイル入出力エラー
    Io(String),
    /// OSC 受信エラー
    Osc(String),
    /// テレメトリ送信・書き出しエラー
    Telemetry(String),
    /// 汎用メッセージエラー
    Message(String),
}

/// Tauri コマンド共通の戻り値型
pub(crate) type AppResult<T> = Result<T, AppError>;

impl fmt::Display for AppError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::InvalidConfig(m)
            | Self::Io(m)
            | Self::Osc(m)
            | Self::Telemetry(m)
            | Self::Message(m) => f.write_str(m),
        }
    }
}

impl std::error::Error for AppError {}

impl Serialize for AppError {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(&self.to_string())
    }
}

impl From<String> for AppError {
    fn from(message: String) -> Self {
        Self::Message(message)
    }
}

impl From<std::io::Error> for AppError {
    fn from(err: std::io::Error) -> Self {
        Self::Io(err.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn serializes_as_plain_message_string() {
        let err = AppError::InvalidConfig("不正な設定".to_string());
        let json = serde_json::to_string(&err).expect("serialize");
        assert_eq!(json, "\"不正な設定\"");
    }
}
