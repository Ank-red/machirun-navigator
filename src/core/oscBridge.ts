/** Tauri 専用ループバック限定 OSC 位置受信ブリッジ */

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { IS_TAURI } from "./platform.ts";
import type { OscConfig, OscPoseEvent, OscStatus } from "./types.ts";

/** Rust 側から OSC 座標を受信するイベント名 */
export const EVENT_OSC_POSE = "navigator://osc-pose";

/**
 * 現在の OSC 受信ステータスを取得する（非 Tauri では `null`）
 */
export async function getOscStatus(): Promise<OscStatus | null> {
  if (!IS_TAURI) return null;
  return invoke<OscStatus>("get_osc_status");
}

/**
 * ループバック限定 OSC 受信を開始する
 */
export async function startOscListener(config: OscConfig): Promise<OscStatus> {
  if (!IS_TAURI) {
    throw new Error("OSC 位置受信はデスクトップアプリ版でのみ利用できます");
  }
  return invoke<OscStatus>("start_osc_listener", { config });
}

/**
 * 稼働中の OSC 受信を停止する
 */
export async function stopOscListener(): Promise<OscStatus | null> {
  if (!IS_TAURI) return null;
  return invoke<OscStatus>("stop_osc_listener");
}

/**
 * OSC 座標受信イベントの購読を開始し、解除関数を返す
 */
export async function subscribeOscPose(
  onPose: (event: OscPoseEvent) => void,
): Promise<() => void> {
  if (!IS_TAURI) return () => {};
  return listen<OscPoseEvent>(EVENT_OSC_POSE, (event) => {
    onPose(event.payload);
  });
}
