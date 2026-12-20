//! デスクトップアプリ実行バイナリのエントリポイント
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    machirun_navigator_lib::run();
}
