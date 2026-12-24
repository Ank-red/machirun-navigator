/** 実行環境判定および安全な localStorage 永続化ヘルパー（@ankred/toolkit-ui 再エクスポート） */

import {
  isTauriRuntime,
  readStorageBoolean,
  readStorageString,
  writeStorageBoolean,
  writeStorageString,
} from "@ankred/toolkit-ui";

export {
  readStorageBoolean,
  readStorageString,
  writeStorageBoolean,
  writeStorageString,
};

/** ビルド時に Tauri ターゲットとして構築されたか（Web ビルドでは false に畳み込まれる） */
export const IS_TAURI_BUILD: boolean =
  typeof __IS_TAURI_BUILD__ === "boolean" ? __IS_TAURI_BUILD__ : true;

/** Tauri デスクトップ環境で動作しているかどうかの実行時判定フラグ */
export const IS_TAURI = isTauriRuntime();

/** Tauri 環境外でデスクトップ専用機能が呼ばれた際の案内メッセージ */
export const TAURI_ONLY_ERROR_MESSAGE =
  "この機能はデスクトップアプリ版でのみ利用できます";
