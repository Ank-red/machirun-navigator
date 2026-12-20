/** Tauri 専用ローカル地図フォルダ選択・安全読込ブリッジ */

import { invoke } from "@tauri-apps/api/core";
import { IS_TAURI } from "./platform.ts";

/** ローカル地図フォルダ内マニフェスト読込結果 */
export interface LocalMapManifestPayload {
  readonly folderPath: string;
  readonly manifestJson: string;
  readonly jsonFiles: readonly string[];
}

/** ローカル地図フォルダ内テキスト読込結果 */
export interface LocalMapTextPayload {
  readonly relativePath: string;
  readonly content: string;
  readonly sizeBytes: number;
}

/** ローカル地図フォルダ内画像読込結果 */
export interface LocalMapImagePayload {
  readonly relativePath: string;
  readonly dataUrl: string;
  readonly sizeBytes: number;
}

/** ネイティブフォルダ選択ダイアログで地図フォルダを選択する */
export async function pickLocalMapFolder(): Promise<string | null> {
  if (!IS_TAURI) return null;
  return invoke<string | null>("pick_local_map_folder");
}

/** 選択フォルダ内の `manifest.json` を検証読込する */
export async function readLocalMapManifest(
  folderPath: string,
): Promise<LocalMapManifestPayload> {
  if (!IS_TAURI) {
    throw new Error("ローカルフォルダ読込はデスクトップアプリ版専用です");
  }
  return invoke<LocalMapManifestPayload>("read_local_map_manifest", {
    folderPath,
  });
}

/** 選択フォルダ内の GeoJSON / JSON ファイルを検証読込する */
export async function readLocalMapText(
  folderPath: string,
  relativePath: string,
): Promise<LocalMapTextPayload> {
  if (!IS_TAURI) {
    throw new Error("ローカルフォルダ読込はデスクトップアプリ版専用です");
  }
  return invoke<LocalMapTextPayload>("read_local_map_text", {
    folderPath,
    relativePath,
  });
}

/** 選択フォルダ内の背景画像を検証読込する */
export async function readLocalMapImage(
  folderPath: string,
  relativePath: string,
): Promise<LocalMapImagePayload> {
  if (!IS_TAURI) {
    throw new Error("ローカルフォルダ読込はデスクトップアプリ版専用です");
  }
  return invoke<LocalMapImagePayload>("read_local_map_image", {
    folderPath,
    relativePath,
  });
}
