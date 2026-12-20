/** 実行環境判定および安全な localStorage 永続化ヘルパー */

/** Tauri デスクトップ環境で動作しているかどうかの判定フラグ */
export const IS_TAURI =
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/** Tauri 環境外でデスクトップ専用機能が呼ばれた際の案内メッセージ */
export const TAURI_ONLY_ERROR_MESSAGE =
  "この機能はデスクトップアプリ版でのみ利用できます";

/**
 * localStorage から文字列値を安全に読み込む
 */
export function readStorageString(key: string, fallback: string): string;
export function readStorageString(key: string): string | null;
export function readStorageString(
  key: string,
  fallback: string | null = null,
): string | null {
  try {
    const saved = localStorage.getItem(key);
    return saved === null ? fallback : saved;
  } catch {
    return fallback;
  }
}

/**
 * localStorage へ文字列値を安全に書き込む
 */
export function writeStorageString(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // ストレージ利用不可・容量超過時は無視
  }
}

/**
 * localStorage から真偽値を安全に読み込む
 */
export function readStorageBoolean(key: string, fallback: boolean): boolean {
  const saved = readStorageString(key);
  if (saved === null) return fallback;
  return saved === "true";
}

/**
 * localStorage へ真偽値を安全に書き込む
 */
export function writeStorageBoolean(key: string, value: boolean): void {
  writeStorageString(key, String(value));
}
