/** Tauri 専用ループバック限定 OSC 位置受信・設定永続化・リレー状態ブリッジ */

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { IS_TAURI, readStorageString, writeStorageString } from "./platform.ts";
import type {
  OscConfig,
  OscPoseEvent,
  OscRelayRole,
  OscStatus,
} from "./types.ts";

/** OSC 座標受信イベント名（Rust 側から送出） */
export const EVENT_OSC_POSE = "navigator://osc-pose";

/** OSC リレー状態変更イベント名（Rust 側から送出） */
export const EVENT_OSC_STATUS = "navigator://osc-status";

/** OSC 接続設定（ホスト・ポート・自動開始）を永続化する localStorage キー */
export const OSC_CONFIG_STORAGE_KEY = "machirun_navigator_osc_config";

/** 既定の OSC ループバックホスト */
export const DEFAULT_OSC_HOST = "127.0.0.1";

/** 既定の VRChat OSC 受信ポート番号 */
export const DEFAULT_OSC_PORT = 9001;

/** OSC 受信ポート番号の許容最小値 */
export const MIN_OSC_PORT = 1;

/** OSC 受信ポート番号の許容最大値 */
export const MAX_OSC_PORT = 65535;

/** localStorage に永続化する OSC 接続設定 */
export interface StoredOscConfig {
  /** ループバックホスト（`127.0.0.1` / `localhost` / `::1`） */
  readonly host: string;
  /** UDP 受信ポート番号（1〜65535） */
  readonly port: number;
  /** 次回起動時に自動受信開始するかどうか（既定 `false`） */
  readonly autoStart: boolean;
}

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

const DEFAULT_STORED_OSC_CONFIG: StoredOscConfig = {
  host: DEFAULT_OSC_HOST,
  port: DEFAULT_OSC_PORT,
  autoStart: false,
};

/**
 * OSC 受信ホストを検証・正規化する（ループバックアドレスのみ許可）
 */
export function normalizeLoopbackHost(rawHost: unknown): string | null {
  if (typeof rawHost !== "string") return null;
  const trimmed = rawHost.trim();
  if (trimmed === "127.0.0.1" || trimmed.toLowerCase() === "localhost") {
    return "127.0.0.1";
  }
  if (trimmed === "::1" || trimmed === "[::1]") {
    return "::1";
  }
  return null;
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
 * 保存済み JSON 文字列から安全な `StoredOscConfig` を復元する
 */
export function parseStoredOscConfig(raw: string | null): StoredOscConfig {
  if (!raw) return { ...DEFAULT_STORED_OSC_CONFIG };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ...DEFAULT_STORED_OSC_CONFIG };
    }
    const obj = parsed as Record<string, unknown>;
    const host = normalizeLoopbackHost(obj.host) ?? DEFAULT_OSC_HOST;
    const portCheck = validateOscPort(obj.port);
    const port = portCheck.ok ? portCheck.port : DEFAULT_OSC_PORT;
    const autoStart = obj.autoStart === true;
    return { host, port, autoStart };
  } catch {
    return { ...DEFAULT_STORED_OSC_CONFIG };
  }
}

/**
 * `localStorage` から保存済み OSC 接続設定を読み込む
 */
export function loadStoredOscConfig(): StoredOscConfig {
  return parseStoredOscConfig(readStorageString(OSC_CONFIG_STORAGE_KEY));
}

/**
 * OSC 接続設定を `localStorage` へ即座に保存する（不正値は安全側へ丸める）
 */
export function saveStoredOscConfig(config: StoredOscConfig): void {
  const host = normalizeLoopbackHost(config.host) ?? DEFAULT_OSC_HOST;
  const portCheck = validateOscPort(config.port);
  const port = portCheck.ok ? portCheck.port : DEFAULT_OSC_PORT;
  const payload: StoredOscConfig = {
    host,
    port,
    autoStart: Boolean(config.autoStart),
  };
  writeStorageString(OSC_CONFIG_STORAGE_KEY, JSON.stringify(payload));
}

/**
 * Rust 側の `OscStatus` からフロントエンドのホスト・ポート設定を上書き同期すべきか判定する
 *
 * 停止中（`isListening === false`）は Rust の既定値（`127.0.0.1:9001`）で保存済み設定を
 * 潰さないため、`isListening === true` の実稼働値のみ同期する。
 */
export function shouldSyncOscConfigFromStatus(
  status: Pick<OscStatus, "isListening"> | null | undefined,
): boolean {
  return Boolean(status?.isListening);
}

/**
 * リレーロール値を UI 表示ラベルおよびトーン種別へ変換する
 */
export function resolveOscRelayRoleDisplay(role: OscRelayRole): {
  readonly label: string;
  readonly description: string;
  readonly chipClass: string;
} {
  switch (role) {
    case "leader":
      return {
        label: "親受信（共有元）",
        description:
          "このアプリがポートを保持し、他の Machirun アプリへ座標を中継しています。",
        chipClass: "primary",
      };
    case "follower":
      return {
        label: "共有受信中",
        description:
          "他の Machirun アプリが保持するポートから座標を共有受信しています。",
        chipClass: "secondary",
      };
    case "conflict":
      return {
        label: "ポート競合",
        description:
          "他の非対応アプリケーションがこのポートを使用中のため受信できません。",
        chipClass: "error",
      };
    case "stopped":
      return {
        label: "停止中",
        description: "OSC 受信は停止しています。",
        chipClass: "border",
      };
  }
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

/**
 * OSC リレー状態変更イベントの購読を開始し、解除関数を返す
 */
export async function subscribeOscStatus(
  onStatus: (status: OscStatus) => void,
): Promise<() => void> {
  if (!IS_TAURI) return () => {};
  return listen<OscStatus>(EVENT_OSC_STATUS, (event) => {
    onStatus(event.payload);
  });
}
