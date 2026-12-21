/** SteamVR / OpenVR オーバーレイの型定義・状態変換・Tauri IPC 連携アダプタ */

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  estimateRemainingDurationSec,
  formatDistanceM,
  formatDurationSec,
} from "./navigationMonitor.ts";
import { IS_TAURI } from "./platform.ts";
import { TRAVEL_MODE_ORDER } from "./routingAdapter.ts";
import type { UnlistenFn } from "@tauri-apps/api/event";
import type {
  MapOrientationMode,
  PositionSnapshot,
  RoutePlan,
  RouteProgress,
  TravelMode,
} from "@ankred/toolkit-machirun";

/** VR オーバーレイのボタン押下アクションイベント名 */
export const EVENT_VR_OVERLAY_ACTION = "navigator://vr-overlay-action";

/** VR オーバーレイ状態更新イベント名 */
export const EVENT_VR_OVERLAY_STATUS = "navigator://vr-overlay-status";

/** VR 側タッチ操作による設定変更イベント名 */
export const EVENT_VR_OVERLAY_CONFIG_CHANGED =
  "navigator://vr-overlay-config-changed";

/** VR オーバーレイ操作エラーイベント名 */
export const EVENT_VR_OVERLAY_ERROR = "navigator://vr-overlay-error";

/** VR オーバーレイから送出されるボタン操作 ID */
export type NavigatorVrActionId =
  "toggle_heading_mode" | "cycle_travel_mode" | "reroute_or_clear";

/** パネル配置方式（左手首 / 視界固定） */
export type PanelPlacement = "wrist" | "headLocked";

/** マウントプリセット種別 */
export type MountPreset =
  "leftInnerWrist" | "leftForearm" | "leftBackHand" | "rightInnerWrist";

/** 共存モード種別 */
export type CoexistenceMode = "exclusiveTab" | "stackedOffset";

/** 視界固定時の置き方設定 */
export interface VrHeadLockedConfig {
  readonly side: "left" | "right";
  readonly infoPosition: "above" | "below" | "oppositeSide" | "hidden";
  readonly horizontalAngleDeg: number;
  readonly verticalAngleDeg: number;
  readonly distanceM: number;
  readonly buttonsWidthM: number;
  readonly infoWidthM: number;
  readonly idleAlpha: number;
  readonly infoAlpha: number;
  readonly pointerHand: "either" | "left" | "right";
  readonly rayMaxDistanceM: number;
}

/** 装着位置微調整オフセット */
export interface VrCustomOffset {
  readonly xM: number;
  readonly yM: number;
  readonly zM: number;
  readonly pitchDeg: number;
  readonly yawDeg: number;
  readonly rollDeg: number;
}

/** 腕時計チラ見ジェスチャー設定 */
export interface VrWatchGestureConfig {
  readonly enabled: boolean;
  readonly showNormalAngleDeg: number;
  readonly hideNormalAngleDeg: number;
  readonly showGazeAngleDeg: number;
  readonly hideGazeAngleDeg: number;
  readonly minDistanceM: number;
  readonly maxDistanceM: number;
}

/** 光線ポインタ操作判定設定 */
export interface VrTouchConfig {
  readonly rayMaxDistanceM: number;
  readonly debounceMs: number;
  readonly hapticPulseUs: number;
  readonly pointerOffsetM: [number, number, number];
}

/** VR オーバーレイ動作設定 */
export interface VrOverlayConfig {
  readonly widthM: number;
  readonly alpha: number;
  readonly sortOrder: number;
  readonly mountPreset: MountPreset;
  readonly coexistenceMode: CoexistenceMode;
  readonly customOffset: VrCustomOffset;
  readonly watchGesture: VrWatchGestureConfig;
  readonly touch: VrTouchConfig;
  readonly fontPath: string | null;
  readonly openvrDllPath: string | null;
  readonly peerDir: string | null;
  readonly extraExternalKeys: string[];
  readonly autoEvadeExternal: boolean;
  readonly evadeSortOrderBoost: number;
  readonly diagnosticsEnabled: boolean;
  readonly diagnosticsLogPath: string | null;
  readonly placement: PanelPlacement;
  readonly headLocked: VrHeadLockedConfig;
}

/** 同一手の対応ピア情報 */
export interface VrOverlayPeerInfo {
  readonly appId: string;
  readonly displayName: string;
  readonly shortLabel: string;
  readonly accentHex: string;
  readonly hand: "left" | "right";
  readonly mountPreset: MountPreset;
  readonly pid: number;
  readonly updatedAtMs: number;
}

/** VR オーバーレイの現在ランタイム状態 */
export interface VrOverlayStatus {
  readonly running: boolean;
  readonly steamvrConnected: boolean;
  readonly backendName: string;
  readonly visible: boolean;
  readonly isActivePeer: boolean;
  readonly activePeerId: string | null;
  readonly peers: VrOverlayPeerInfo[];
  readonly externalConflicts: string[];
  readonly hoveredButtonId: string | null;
  readonly mountPreset: MountPreset;
  readonly effectiveMountPreset?: MountPreset;
  readonly autoEvaded?: boolean;
  readonly coexistenceMode: CoexistenceMode;
  readonly diagnosticsSummary?: string | null;
  readonly lastError: string | null;
}

/** Rust 側 VR パネル描画へ同期するナビ表示状態 */
export interface NavigatorVrPanelState {
  readonly nextInstruction: string;
  readonly destinationLabel: string;
  readonly remainingDistanceText: string;
  readonly etaText: string;
  readonly travelMode: TravelMode;
  readonly orientationMode: MapOrientationMode;
  readonly headingDeg: number | null;
  readonly headingCalibrated: boolean;
  readonly speedKmh: number | null;
  readonly oscConnected: boolean;
  readonly hasRoute: boolean;
  readonly canReroute: boolean;
  readonly isOffRoute: boolean;
  readonly isArrived: boolean;
}

/** VR パネル状態構築の入力 */
export interface NavigatorVrPanelInput {
  readonly routePlan: RoutePlan | null;
  readonly routeProgress: RouteProgress | null;
  readonly destinationLabel: string;
  readonly travelMode: TravelMode;
  readonly orientationMode: MapOrientationMode;
  readonly currentPosition: PositionSnapshot | null;
  readonly oscListening: boolean;
  readonly canReroute: boolean;
}

const VALID_ACTIONS = new Set<string>([
  "toggle_heading_mode",
  "cycle_travel_mode",
  "reroute_or_clear",
]);

/**
 * 既定の VR オーバーレイ動作設定を生成する
 */
export function defaultVrOverlayConfig(): VrOverlayConfig {
  return {
    widthM: 0.145,
    alpha: 0.94,
    sortOrder: 60,
    mountPreset: "leftInnerWrist",
    coexistenceMode: "exclusiveTab",
    customOffset: {
      xM: 0,
      yM: 0,
      zM: 0,
      pitchDeg: 0,
      yawDeg: 0,
      rollDeg: 0,
    },
    watchGesture: {
      enabled: true,
      showNormalAngleDeg: 55,
      hideNormalAngleDeg: 65,
      showGazeAngleDeg: 45,
      hideGazeAngleDeg: 55,
      minDistanceM: 0.15,
      maxDistanceM: 0.85,
    },
    touch: {
      rayMaxDistanceM: 0.6,
      debounceMs: 350,
      hapticPulseUs: 1800,
      pointerOffsetM: [0, 0, -0.055],
    },
    fontPath: null,
    openvrDllPath: null,
    peerDir: null,
    extraExternalKeys: [],
    autoEvadeExternal: true,
    evadeSortOrderBoost: 200,
    diagnosticsEnabled: false,
    diagnosticsLogPath: null,
    placement: "wrist",
    headLocked: {
      side: "right",
      infoPosition: "above",
      horizontalAngleDeg: 24,
      verticalAngleDeg: -10,
      distanceM: 0.9,
      buttonsWidthM: 0.2,
      infoWidthM: 0.2,
      idleAlpha: 0.45,
      infoAlpha: 0.85,
      pointerHand: "either",
      rayMaxDistanceM: 2.5,
    },
  };
}

/**
 * 部分設定へ既定値を補完した正規化済み VR オーバーレイ設定を返す
 */
export function normalizeVrOverlayConfig(
  raw: Partial<VrOverlayConfig> | null | undefined,
): VrOverlayConfig {
  const defaults = defaultVrOverlayConfig();
  if (!raw || typeof raw !== "object") return defaults;
  return {
    ...defaults,
    ...raw,
    customOffset: {
      ...defaults.customOffset,
      ...(raw.customOffset ?? {}),
    },
    watchGesture: {
      ...defaults.watchGesture,
      ...(raw.watchGesture ?? {}),
    },
    touch: {
      ...defaults.touch,
      ...(raw.touch ?? {}),
    },
    extraExternalKeys: Array.isArray(raw.extraExternalKeys)
      ? raw.extraExternalKeys
      : defaults.extraExternalKeys,
    placement: raw.placement === "headLocked" ? "headLocked" : "wrist",
    headLocked: {
      ...defaults.headLocked,
      ...(raw.headLocked ?? {}),
    },
  };
}

/**
 * 停止状態の既定ランタイムステータスを生成する
 */
export function defaultVrOverlayStatus(
  config: VrOverlayConfig,
): VrOverlayStatus {
  return {
    running: false,
    steamvrConnected: false,
    backendName: IS_TAURI ? "OpenVR (停止中)" : "デスクトップ版専用",
    visible: false,
    isActivePeer: false,
    activePeerId: null,
    peers: [],
    externalConflicts: [],
    hoveredButtonId: null,
    mountPreset: config.mountPreset,
    effectiveMountPreset: config.mountPreset,
    autoEvaded: false,
    coexistenceMode: config.coexistenceMode,
    diagnosticsSummary: null,
    lastError: null,
  };
}

/**
 * 現在のナビ状態から Rust 側 VR パネル同期ペイロードを組み立てる
 */
export function buildNavigatorVrPanelState(
  input: NavigatorVrPanelInput,
): NavigatorVrPanelState {
  const plan = input.routePlan;
  const progress = input.routeProgress;
  const nextStep = plan
    ? (plan.steps[progress?.nextStepIndex ?? 0] ?? plan.steps[0] ?? null)
    : null;

  const nextInstruction = !plan
    ? "案内待機中"
    : progress?.isArrived
      ? "目的地に到着しました"
      : (nextStep?.instruction ?? "経路に沿って進行");

  const transitLine = nextStep?.transitLineName?.trim();
  const destinationLabel = transitLine
    ? `${input.destinationLabel || "目的地"} (${transitLine})`
    : input.destinationLabel || (plan ? "ルート案内中" : "目的地未設定");

  const remainingDistanceText = plan
    ? formatDistanceM(
        progress ? progress.remainingDistanceM : plan.totalDistanceM,
      )
    : "--";
  const etaText = plan
    ? formatDurationSec(estimateRemainingDurationSec(plan, progress))
    : "--";

  const pos = input.currentPosition;
  const headingDeg =
    pos && pos.yawDeg !== undefined && Number.isFinite(pos.yawDeg)
      ? Math.round(((pos.yawDeg % 360) + 360) % 360)
      : null;
  const speedKmh =
    pos && Number.isFinite(pos.speedMps)
      ? Math.round(pos.speedMps * 3.6)
      : null;

  return {
    nextInstruction,
    destinationLabel,
    remainingDistanceText,
    etaText,
    travelMode: input.travelMode,
    orientationMode: input.orientationMode,
    headingDeg,
    headingCalibrated: Boolean(pos?.headingCalibrated),
    speedKmh,
    oscConnected: input.oscListening,
    hasRoute: plan !== null,
    canReroute: input.canReroute,
    isOffRoute: Boolean(progress?.isOffRoute),
    isArrived: Boolean(progress?.isArrived),
  };
}

/** 地図回転モードを切り替える */
export function nextOrientationMode(
  current: MapOrientationMode,
): MapOrientationMode {
  return current === "north-up" ? "heading-up" : "north-up";
}

/** 移動モードを `driving` → `transit` → `walking` 順で切り替える */
export function nextTravelMode(current: TravelMode): TravelMode {
  const idx = TRAVEL_MODE_ORDER.indexOf(current);
  const nextIdx = (idx + 1) % TRAVEL_MODE_ORDER.length;
  return TRAVEL_MODE_ORDER[nextIdx] ?? "driving";
}

/** VR パネル配置方式の日本語ラベルを返す */
export function placementLabel(placement: PanelPlacement): string {
  return placement === "headLocked" ? "視界に固定" : "左手首";
}

/** VR オーバーレイを開始する（非 Tauri では拒否） */
export async function startVrOverlay(
  config: VrOverlayConfig,
): Promise<VrOverlayStatus> {
  if (!IS_TAURI) {
    throw new Error("VR オーバーレイはデスクトップアプリ版でのみ利用できます");
  }
  return invoke<VrOverlayStatus>("start_vr_overlay", { config });
}

/** VR オーバーレイを停止する（非 Tauri では拒否） */
export async function stopVrOverlay(): Promise<VrOverlayStatus> {
  if (!IS_TAURI) {
    throw new Error("VR オーバーレイはデスクトップアプリ版でのみ利用できます");
  }
  return invoke<VrOverlayStatus>("stop_vr_overlay");
}

/** VR オーバーレイ設定を更新する */
export async function updateVrOverlayConfig(
  config: VrOverlayConfig,
): Promise<VrOverlayStatus> {
  if (!IS_TAURI) return defaultVrOverlayStatus(config);
  return invoke<VrOverlayStatus>("update_vr_overlay_config", { config });
}

/** VR オーバーレイ稼働状態を取得する */
export async function getVrOverlayStatus(
  fallbackConfig: VrOverlayConfig = defaultVrOverlayConfig(),
): Promise<VrOverlayStatus> {
  if (!IS_TAURI) return defaultVrOverlayStatus(fallbackConfig);
  return invoke<VrOverlayStatus>("get_vr_overlay_status");
}

/** ナビゲーション状態を Rust 側 VR パネルへ同期する */
export async function syncVrOverlayPanel(
  panel: NavigatorVrPanelState,
): Promise<void> {
  if (!IS_TAURI) return;
  await invoke<void>("sync_vr_overlay_panel", { panel });
}

/** VR パネルの PNG プレビュー（Data URL）を生成する */
export async function renderVrOverlayPreview(
  config?: VrOverlayConfig,
): Promise<string> {
  if (!IS_TAURI) return "";
  return invoke<string>("render_vr_overlay_preview", {
    config: config ?? null,
  });
}

/** 同一手の別対応アプリへアクティブタブを切り替える */
export async function switchVrOverlayPeer(targetAppId: string): Promise<void> {
  if (!IS_TAURI) return;
  await invoke<void>("switch_vr_overlay_peer", { targetAppId });
}

/** VR オーバーレイのボタン操作イベントを購読する */
export async function listenVrOverlayAction(
  handler: (action: NavigatorVrActionId) => void,
): Promise<UnlistenFn> {
  if (!IS_TAURI) return () => {};
  return listen<string>(EVENT_VR_OVERLAY_ACTION, (event) => {
    if (VALID_ACTIONS.has(event.payload)) {
      handler(event.payload as NavigatorVrActionId);
    }
  });
}

/** VR オーバーレイ状態更新イベントを購読する */
export async function listenVrOverlayStatus(
  handler: (status: VrOverlayStatus) => void,
): Promise<UnlistenFn> {
  if (!IS_TAURI) return () => {};
  return listen<VrOverlayStatus>(EVENT_VR_OVERLAY_STATUS, (event) => {
    handler(event.payload);
  });
}

/** VR 側タッチ操作による設定変更イベントを購読する */
export async function listenVrOverlayConfigChanged(
  handler: (config: VrOverlayConfig) => void,
): Promise<UnlistenFn> {
  if (!IS_TAURI) return () => {};
  return listen<VrOverlayConfig>(EVENT_VR_OVERLAY_CONFIG_CHANGED, (event) => {
    handler(event.payload);
  });
}

/** VR オーバーレイエラーイベントを購読する */
export async function listenVrOverlayError(
  handler: (message: string) => void,
): Promise<UnlistenFn> {
  if (!IS_TAURI) return () => {};
  return listen<string>(EVENT_VR_OVERLAY_ERROR, (event) => {
    handler(event.payload);
  });
}
