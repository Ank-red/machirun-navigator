/** Tauri 専用ループバック限定 OSC 位置受信・設定永続化・テレメトリ調停ブリッジ（Tauri 動的分離） */

import type { ToneRole } from "aquarim";
import {
  IS_TAURI,
  readStorageString,
  TAURI_ONLY_ERROR_MESSAGE,
  writeStorageString,
} from "./platform.ts";
import type {
  OscBindMode,
  OscConfig,
  OscPoseEvent,
  OscRelayRole,
  OscStatus,
  TelemetryOwnershipStatus,
} from "./types.ts";

/** OSC 座標受信イベント名（Rust 側から送出） */
const EVENT_OSC_POSE = "navigator://osc-pose";

/** OSC リレー状態変更イベント名（Rust 側から送出） */
const EVENT_OSC_STATUS = "navigator://osc-status";

/** OSC 接続設定（モード・ホスト・ポート・自動開始）を永続化する localStorage キー */
const OSC_CONFIG_STORAGE_KEY = "machirun_navigator_osc_config";

/** 既定の OSC ポート割当方式（`OSCQuery` 空きポート自動割当） */
const DEFAULT_OSC_MODE: OscBindMode = "auto";

/** 既定の OSC ループバックホスト */
export const DEFAULT_OSC_HOST = "127.0.0.1";

/** 既定の VRChat OSC 受信ポート番号 */
export const DEFAULT_OSC_PORT = 9001;

/** OSC 受信ポート番号の許容最小値 */
const MIN_OSC_PORT = 1;

/** OSC 受信ポート番号の許容最大値 */
const MAX_OSC_PORT = 65535;

const INVALID_HOST_ERROR =
  "OSC 受信ホストにはループバックアドレス（127.0.0.1 / localhost / ::1）を指定してください。";

const INVALID_PORT_ERROR =
  "OSC 受信ポートには 1〜65535 の整数を指定してください。";

/** LocalStorage に永続化する OSC 接続設定 */
export interface StoredOscConfig {
  readonly mode: OscBindMode;
  readonly host: string;
  readonly port: number;
  readonly autoStart: boolean;
}

/** OSC ホスト検証結果 */
export type OscHostValidationResult =
  | { readonly ok: true; readonly host: string }
  | { readonly ok: false; readonly error: string };

/** OSC ポート検証結果 */
export type OscPortValidationResult =
  | { readonly ok: true; readonly port: number }
  | { readonly ok: false; readonly error: string };

/** 位置追跡リセット対象インタフェース */
export interface ResettablePositionTracker {
  reset(): void;
}

const DEFAULT_STORED_OSC_CONFIG: StoredOscConfig = {
  mode: DEFAULT_OSC_MODE,
  host: DEFAULT_OSC_HOST,
  port: DEFAULT_OSC_PORT,
  autoStart: false,
};

/** OSC ポート割当モードを安全に正規化する */
function normalizeOscBindMode(rawMode: unknown): OscBindMode {
  return rawMode === "manual" ? "manual" : DEFAULT_OSC_MODE;
}

/** OSC 受信ホストを検証・正規化する（ループバックアドレスのみ許可） */
function normalizeLoopbackHost(rawHost: unknown): string | null {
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

/** OSC 受信ホストが許可されたループバックアドレスであるか検証・正規化する */
export function validateOscHost(rawHost: unknown): OscHostValidationResult {
  const normalized = normalizeLoopbackHost(rawHost);
  if (!normalized) {
    return { ok: false, error: INVALID_HOST_ERROR };
  }
  return { ok: true, host: normalized };
}

/** OSC 受信ポート番号が 1〜65535 の整数であるか検証する */
export function validateOscPort(rawPort: unknown): OscPortValidationResult {
  const isValidType =
    typeof rawPort === "number" ||
    (typeof rawPort === "string" && rawPort.trim().length > 0);
  const parsed = isValidType ? Number(rawPort) : Number.NaN;
  if (
    !Number.isInteger(parsed) ||
    parsed < MIN_OSC_PORT ||
    parsed > MAX_OSC_PORT
  ) {
    return { ok: false, error: INVALID_PORT_ERROR };
  }
  return { ok: true, port: parsed };
}

/** 保存済み JSON 文字列から安全な `StoredOscConfig` を復元する */
export function parseStoredOscConfig(raw: string | null): StoredOscConfig {
  if (!raw) return { ...DEFAULT_STORED_OSC_CONFIG };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ...DEFAULT_STORED_OSC_CONFIG };
    }
    const obj = parsed as Record<string, unknown>;
    const mode = normalizeOscBindMode(obj["mode"]);
    const host = normalizeLoopbackHost(obj["host"]) ?? DEFAULT_OSC_HOST;
    const portCheck = validateOscPort(obj["port"]);
    return {
      mode,
      host,
      port: portCheck.ok ? portCheck.port : DEFAULT_OSC_PORT,
      autoStart: obj["autoStart"] === true,
    };
  } catch {
    return { ...DEFAULT_STORED_OSC_CONFIG };
  }
}

/** `localStorage` から保存済み OSC 接続設定を読み込む */
export function loadStoredOscConfig(): StoredOscConfig {
  return parseStoredOscConfig(readStorageString(OSC_CONFIG_STORAGE_KEY));
}

/** OSC 接続設定を `localStorage` へ即座に保存する（不正値は安全側へ丸める） */
export function saveStoredOscConfig(config: StoredOscConfig): void {
  const mode = normalizeOscBindMode(config.mode);
  const host = normalizeLoopbackHost(config.host) ?? DEFAULT_OSC_HOST;
  const portCheck = validateOscPort(config.port);
  const payload: StoredOscConfig = {
    mode,
    host,
    port: portCheck.ok ? portCheck.port : DEFAULT_OSC_PORT,
    autoStart: Boolean(config.autoStart),
  };
  writeStorageString(OSC_CONFIG_STORAGE_KEY, JSON.stringify(payload));
}

/** 実稼働中ステータスのみホスト・ポート設定へ同期すべきか判定する */
export function shouldSyncOscConfigFromStatus(
  status: Pick<OscStatus, "isListening"> | null | undefined,
): boolean {
  return Boolean(status?.isListening);
}

/** リレーロール値を UI 表示ラベルおよびトーン種別へ変換する */
export function resolveOscRelayRoleDisplay(role: OscRelayRole): {
  readonly label: string;
  readonly description: string;
  readonly chipClass: string;
  readonly tone: ToneRole;
} {
  switch (role) {
    case "oscquery":
      return {
        label: "自動割当 (OSCQuery)",
        description:
          "空きポートを自動割当して VRChat から直接受信しています（9001 番ポートを占有しません）。",
        chipClass: "primary",
        tone: "primary",
      };
    case "leader":
      return {
        label: "親受信（共有元）",
        description:
          "このアプリがポートを保持し、他の Machirun アプリへ座標を中継しています。",
        chipClass: "primary",
        tone: "primary",
      };
    case "follower":
      return {
        label: "共有受信中",
        description:
          "他の Machirun アプリが保持するポートから座標を共有受信しています。",
        chipClass: "secondary",
        tone: "secondary",
      };
    case "conflict":
      return {
        label: "ポート競合",
        description:
          "他の非対応アプリケーションがこのポートを使用中のため受信できません。",
        chipClass: "error",
        tone: "error",
      };
    case "stopped":
      return {
        label: "停止中",
        description: "OSC 受信は停止しています。",
        chipClass: "border",
        tone: "neutral",
      };
  }
}

/** OSC 受信停止時に位置トラッカーと UI 上の現在地スナップショットを初期化する */
export function resetOscTrackingState(
  tracker: ResettablePositionTracker,
  clearPosition: () => void,
): void {
  tracker.reset();
  clearPosition();
}

/** 現在の OSC 受信ステータスを取得する（非 Tauri では `null`） */
export async function getOscStatus(): Promise<OscStatus | null> {
  if (typeof __IS_TAURI_BUILD__ === "boolean" && !__IS_TAURI_BUILD__) {
    return null;
  }
  if (!IS_TAURI) return null;
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<OscStatus>("get_osc_status");
}

/** エコシステム共有の OSC 受信設定を取得する（非 Tauri では `null`） */
export async function getSharedOscConfig(): Promise<OscConfig | null> {
  if (typeof __IS_TAURI_BUILD__ === "boolean" && !__IS_TAURI_BUILD__) {
    return null;
  }
  if (!IS_TAURI) return null;
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<OscConfig>("get_shared_osc_config");
}

/** エコシステム共有の OSC 受信設定を保存する（非 Tauri では `null`） */
export async function saveSharedOscConfig(
  config: OscConfig,
): Promise<OscConfig | null> {
  if (typeof __IS_TAURI_BUILD__ === "boolean" && !__IS_TAURI_BUILD__) {
    return null;
  }
  if (!IS_TAURI) return null;
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<OscConfig>("save_shared_osc_config", { config });
}

/** プロセス間のテレメトリ単一送信オーナー状態を同期する（非 Tauri では `null`） */
export async function syncTelemetryOwnership(
  optedIn: boolean,
): Promise<TelemetryOwnershipStatus | null> {
  if (typeof __IS_TAURI_BUILD__ === "boolean" && !__IS_TAURI_BUILD__) {
    return null;
  }
  if (!IS_TAURI) return null;
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<TelemetryOwnershipStatus>("sync_telemetry_ownership", {
    optedIn,
  });
}

/** ループバック限定 OSC 受信を開始する */
export async function startOscListener(config: OscConfig): Promise<OscStatus> {
  if (typeof __IS_TAURI_BUILD__ === "boolean" && !__IS_TAURI_BUILD__) {
    throw new Error(TAURI_ONLY_ERROR_MESSAGE);
  }
  if (!IS_TAURI) {
    throw new Error(TAURI_ONLY_ERROR_MESSAGE);
  }
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<OscStatus>("start_osc_listener", { config });
}

/** 稼働中の OSC 受信を停止する */
export async function stopOscListener(): Promise<OscStatus | null> {
  if (typeof __IS_TAURI_BUILD__ === "boolean" && !__IS_TAURI_BUILD__) {
    return null;
  }
  if (!IS_TAURI) return null;
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<OscStatus>("stop_osc_listener");
}

/** OSC 座標受信イベントの購読を開始し、解除関数を返す */
export async function subscribeOscPose(
  onPose: (event: OscPoseEvent) => void,
): Promise<() => void> {
  if (typeof __IS_TAURI_BUILD__ === "boolean" && !__IS_TAURI_BUILD__) {
    return () => {};
  }
  if (!IS_TAURI) return () => {};
  const { listen } = await import("@tauri-apps/api/event");
  return listen<OscPoseEvent>(EVENT_OSC_POSE, (event) => {
    onPose(event.payload);
  });
}

/** OSC リレー状態変更イベントの購読を開始し、解除関数を返す */
export async function subscribeOscStatus(
  onStatus: (status: OscStatus) => void,
): Promise<() => void> {
  if (typeof __IS_TAURI_BUILD__ === "boolean" && !__IS_TAURI_BUILD__) {
    return () => {};
  }
  if (!IS_TAURI) return () => {};
  const { listen } = await import("@tauri-apps/api/event");
  return listen<OscStatus>(EVENT_OSC_STATUS, (event) => {
    onStatus(event.payload);
  });
}
