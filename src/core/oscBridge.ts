/** Tauri 専用ループバック限定 OSC 位置受信ブリッジ */

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { IS_TAURI } from "./platform.ts";
import type { OscConfig, OscPoseEvent, OscStatus } from "./types.ts";

/** OSC 座標受信イベント名（Rust 側から送出） */
export const EVENT_OSC_POSE = "navigator://osc-pose";

/** OSC 受信ポート番号の許容最小値 */
export const MIN_OSC_PORT = 1;

/** OSC 受信ポート番号の許容最大値 */
export const MAX_OSC_PORT = 65535;

/** OSC ポート検証結果 */
export type OscPortValidationResult =
  | { readonly ok: true; readonly port: number }
  | {
      readonly ok: false;
      readonly error: string;
    };

/** 位置追跡リセット対象インタフェース */
export interface ResettablePositionTracker {
  reset(): void;
}

/**
 * OSC 受信ポート番号が 1〜65535 の整数であるか検証する
 */
export function validateOscPort(rawPort: unknown): OscPortValidationResult {
  if (rawPort === null || rawPort === undefined) {
    return {
      ok: false,
      error: "OSC 受信ポートには 1〜65535 の整数を指定してください。",
    };
  }
  if (typeof rawPort === "string" && rawPort.trim().length === 0) {
    return {
      ok: false,
      error: "OSC 受信ポートには 1〜65535 の整数を指定してください。",
    };
  }
  if (typeof rawPort !== "number" && typeof rawPort !== "string") {
    return {
      ok: false,
      error: "OSC 受信ポートには 1〜65535 の整数を指定してください。",
    };
  }
  const parsed = Number(rawPort);
  if (
    !Number.isInteger(parsed) ||
    parsed < MIN_OSC_PORT ||
    parsed > MAX_OSC_PORT
  ) {
    return {
      ok: false,
      error: "OSC 受信ポートには 1〜65535 の整数を指定してください。",
    };
  }
  return { ok: true, port: parsed };
}

/**
 * OSC 受信停止時に位置トラッカーと UI 上の現在地スナップショットを初期化する
 */
export function resetOscTrackingState(
  tracker: ResettablePositionTracker,
  clearPosition: () => void,
): void {
  tracker.reset();
  clearPosition();
}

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
