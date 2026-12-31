/** 実行環境判定および安全な localStorage 永続化ヘルパー */

import {
  isTauriRuntime,
  readStorageBoolean as readAquarimBoolean,
  readStorageString as readAquarimString,
  writeStorageBoolean as writeAquarimBoolean,
  writeStorageString as writeAquarimString,
} from "aquarim";

/** ビルド時に Tauri ターゲットとして構築されたか（Web ビルドでは false に畳み込まれる） */
export const IS_TAURI_BUILD: boolean =
  typeof __IS_TAURI_BUILD__ === "boolean" ? __IS_TAURI_BUILD__ : true;

/** Tauri デスクトップ環境で動作しているかどうかの実行時判定フラグ */
export const IS_TAURI = isTauriRuntime();

/** Tauri 環境外でデスクトップ専用機能が呼ばれた際の案内メッセージ */
export const TAURI_ONLY_ERROR_MESSAGE =
  "この機能はデスクトップアプリ版でのみ利用できます";

/** `localStorage` から文字列を安全に読み取る */
export function readStorageString(key: string): string | null {
  return readAquarimString(key);
}

/** `localStorage` へ文字列を安全に書き込む */
export function writeStorageString(key: string, value: string): void {
  writeAquarimString(key, value);
}

/** `localStorage` から真偽値を安全に読み取る */
export function readStorageBoolean(
  key: string,
  fallback: boolean = false,
): boolean {
  return readAquarimBoolean(key, fallback);
}

/** `localStorage` へ真偽値を安全に書き込む */
export function writeStorageBoolean(key: string, value: boolean): void {
  writeAquarimBoolean(key, value);
}
