/** SteamVR / OpenVR オーバーレイの型定義（ローカルパス非含有）・クランプ・Tauri 動的 IPC アダプタ */

import {
  estimateRemainingDurationSec,
  formatDistanceM,
  formatDurationSec,
} from "@ankred/toolkit-machirun/routing";
import type {
  MapOrientationMode,
  PositionSnapshot,
  RoutePlan,
  RouteProgress,
  TravelMode,
} from "@ankred/toolkit-machirun";
import { IS_TAURI, TAURI_ONLY_ERROR_MESSAGE } from "./platform.ts";
import { TRAVEL_MODE_ORDER } from "./routingAdapter.ts";

/** VR オーバーレイ状態更新イベント名 */
const EVENT_VR_OVERLAY_STATUS = "navigator://vr-overlay-status";

/** VR 側タッチ操作による設定変更イベント名 */
const EVENT_VR_OVERLAY_CONFIG_CHANGED = "navigator://vr-overlay-config-changed";

const MAX_EXTRA_EXTERNAL_KEYS = 32;
const MAX_EXTERNAL_KEY_LEN = 128;

/** 手装着プリセットの選択肢定義 */
export const VR_MOUNT_PRESET_OPTIONS: ReadonlyArray<{
  readonly value: MountPreset;
  readonly label: string;
}> = [
  { value: "leftInnerWrist", label: "左手首・内側" },
  { value: "leftBackHand", label: "左手・甲側" },
  { value: "leftForearm", label: "左前腕・肘寄り" },
  { value: "rightInnerWrist", label: "右手首・内側" },
];

/** 視界固定配置プリセットの選択肢定義 */
export const VR_HEAD_LOCKED_PLACEMENT_OPTIONS: ReadonlyArray<{
  readonly id: VrHeadLockedPlacementOptionId;
  readonly label: string;
  readonly side: "left" | "right";
  readonly infoPosition: "above" | "below" | "oppositeSide" | "hidden";
}> = [
  {
    id: "opposite",
    label: "反対側（既定・Driver と分離）",
    side: "right",
    infoPosition: "oppositeSide",
  },
  {
    id: "rightInline",
    label: "右側・同位置（直列）",
    side: "right",
    infoPosition: "above",
  },
  {
    id: "left",
    label: "左側",
    side: "left",
    infoPosition: "above",
  },
];

/** VR パネルの配置方式（手首装着 / 視界固定 HUD） */
export type PanelPlacement = "wrist" | "headLocked";
/** 手首装着時のマウント位置プリセット識別子 */
export type MountPreset =
  "leftInnerWrist" | "leftForearm" | "leftBackHand" | "rightInnerWrist";
/** 視界固定配置プリセットの選択肢識別子 */
export type VrHeadLockedPlacementOptionId = "opposite" | "rightInline" | "left";
/** 同一装着位置での複数アプリ共存表示モード */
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

/** IPC 境界向けのパス非含有 VR オーバーレイ UI 設定（`toolkit_vr::OverlayUiConfig` 準拠） */
export interface VrOverlayConfig {
  readonly widthM: number;
  readonly alpha: number;
  readonly sortOrder: number;
  readonly mountPreset: MountPreset;
  readonly coexistenceMode: CoexistenceMode;
  readonly customOffset: VrCustomOffset;
  readonly watchGesture: VrWatchGestureConfig;
  readonly touch: VrTouchConfig;
  readonly extraExternalKeys: string[];
  readonly autoEvadeExternal: boolean;
  readonly evadeSortOrderBoost: number;
  readonly diagnosticsEnabled: boolean;
  readonly placement: PanelPlacement;
  readonly headLocked: VrHeadLockedConfig;
  readonly maxUploadHz?: number | null;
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

/** Rust 側 VR パネル描画へ同期するナビ表示状態（Raw RGBA 一本化） */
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
  readonly mapCaption?: string | null;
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
  readonly mapCaption?: string | null;
}

function clampFinite(
  value: unknown,
  fallback: number,
  min: number,
  max: number,
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function clampInt(
  value: unknown,
  fallback: number,
  min: number,
  max: number,
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

function clampMountPreset(value: unknown, fallback: MountPreset): MountPreset {
  if (
    value === "leftInnerWrist" ||
    value === "leftForearm" ||
    value === "leftBackHand" ||
    value === "rightInnerWrist"
  ) {
    return value;
  }
  return fallback;
}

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
    extraExternalKeys: [],
    autoEvadeExternal: true,
    evadeSortOrderBoost: 200,
    diagnosticsEnabled: false,
    placement: "wrist",
    headLocked: {
      side: "right",
      infoPosition: "oppositeSide",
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
    maxUploadHz: null,
  };
}

function normalizeWatchGestureConfig(
  wg: Partial<VrWatchGestureConfig> | undefined,
  d: VrWatchGestureConfig,
): VrWatchGestureConfig {
  const minDist = clampFinite(wg?.minDistanceM, d.minDistanceM, 0.05, 2.0);
  const maxDist = clampFinite(
    wg?.maxDistanceM,
    d.maxDistanceM,
    minDist + 0.05,
    3.0,
  );
  const showNormal = clampFinite(
    wg?.showNormalAngleDeg,
    d.showNormalAngleDeg,
    5,
    90,
  );
  const hideNormal = clampFinite(
    wg?.hideNormalAngleDeg,
    d.hideNormalAngleDeg,
    showNormal,
    120,
  );
  const showGaze = clampFinite(wg?.showGazeAngleDeg, d.showGazeAngleDeg, 5, 90);
  const hideGaze = clampFinite(
    wg?.hideGazeAngleDeg,
    d.hideGazeAngleDeg,
    showGaze,
    120,
  );
  return {
    enabled: typeof wg?.enabled === "boolean" ? wg.enabled : d.enabled,
    showNormalAngleDeg: showNormal,
    hideNormalAngleDeg: hideNormal,
    showGazeAngleDeg: showGaze,
    hideGazeAngleDeg: hideGaze,
    minDistanceM: minDist,
    maxDistanceM: maxDist,
  };
}

function normalizeHudInfoPosition(
  raw: VrHeadLockedConfig["infoPosition"] | undefined,
  fallback: VrHeadLockedConfig["infoPosition"],
): VrHeadLockedConfig["infoPosition"] {
  if (
    raw === "above" ||
    raw === "below" ||
    raw === "hidden" ||
    raw === "oppositeSide"
  ) {
    return raw;
  }
  return fallback;
}

function normalizePointerHand(
  raw: VrHeadLockedConfig["pointerHand"] | undefined,
): VrHeadLockedConfig["pointerHand"] {
  return raw === "left" || raw === "right" ? raw : "either";
}

function normalizeHeadLockedConfig(
  hl: Partial<VrHeadLockedConfig> | undefined,
  d: VrHeadLockedConfig,
): VrHeadLockedConfig {
  return {
    side: hl?.side === "left" ? "left" : "right",
    infoPosition: normalizeHudInfoPosition(hl?.infoPosition, d.infoPosition),
    horizontalAngleDeg: clampFinite(
      hl?.horizontalAngleDeg,
      d.horizontalAngleDeg,
      0,
      60,
    ),
    verticalAngleDeg: clampFinite(
      hl?.verticalAngleDeg,
      d.verticalAngleDeg,
      -45,
      45,
    ),
    distanceM: clampFinite(hl?.distanceM, d.distanceM, 0.3, 3.0),
    buttonsWidthM: clampFinite(hl?.buttonsWidthM, d.buttonsWidthM, 0.05, 1.0),
    infoWidthM: clampFinite(hl?.infoWidthM, d.infoWidthM, 0.05, 1.0),
    idleAlpha: clampFinite(hl?.idleAlpha, d.idleAlpha, 0.1, 1.0),
    infoAlpha: clampFinite(hl?.infoAlpha, d.infoAlpha, 0.1, 1.0),
    pointerHand: normalizePointerHand(hl?.pointerHand),
    rayMaxDistanceM: clampFinite(
      hl?.rayMaxDistanceM,
      d.rayMaxDistanceM,
      0.3,
      3.0,
    ),
  };
}

function normalizeExtraExternalKeys(rawKeys: unknown): string[] {
  if (!Array.isArray(rawKeys)) return [];
  return rawKeys
    .filter((k): k is string => typeof k === "string")
    .map((k) => k.trim())
    .filter((k) => k.length > 0 && k.length <= MAX_EXTERNAL_KEY_LEN)
    .slice(0, MAX_EXTRA_EXTERNAL_KEYS);
}

function normalizeCustomOffsetConfig(
  co: Partial<VrOverlayConfig["customOffset"]> | undefined,
  d: VrOverlayConfig["customOffset"],
): VrOverlayConfig["customOffset"] {
  return {
    xM: clampFinite(co?.xM, d.xM, -0.5, 0.5),
    yM: clampFinite(co?.yM, d.yM, -0.5, 0.5),
    zM: clampFinite(co?.zM, d.zM, -0.5, 0.5),
    pitchDeg: clampFinite(co?.pitchDeg, d.pitchDeg, -180, 180),
    yawDeg: clampFinite(co?.yawDeg, d.yawDeg, -180, 180),
    rollDeg: clampFinite(co?.rollDeg, d.rollDeg, -180, 180),
  };
}

function normalizeTouchConfig(
  tc: Partial<VrOverlayConfig["touch"]> | undefined,
  d: VrOverlayConfig["touch"],
): VrOverlayConfig["touch"] {
  const offsetRaw = tc?.pointerOffsetM;
  return {
    rayMaxDistanceM: clampFinite(
      tc?.rayMaxDistanceM,
      d.rayMaxDistanceM,
      0.1,
      3.0,
    ),
    debounceMs: clampInt(tc?.debounceMs, d.debounceMs, 0, 5000),
    hapticPulseUs: clampInt(tc?.hapticPulseUs, d.hapticPulseUs, 0, 3999),
    pointerOffsetM: [
      clampFinite(offsetRaw?.[0], d.pointerOffsetM[0], -0.5, 0.5),
      clampFinite(offsetRaw?.[1], d.pointerOffsetM[1], -0.5, 0.5),
      clampFinite(offsetRaw?.[2], d.pointerOffsetM[2], -0.5, 0.5),
    ],
  };
}

function normalizeMaxUploadHz(rawHz: unknown): number | null {
  return typeof rawHz === "number" && Number.isFinite(rawHz) && rawHz > 0
    ? clampInt(rawHz, 30, 1, 60)
    : null;
}

/**
 * 部分設定へ既定値を補完し、全数値クランプ・パス項目排除を行った安全な設定を返す
 */
export function normalizeVrOverlayConfig(
  raw: Partial<VrOverlayConfig> | null | undefined,
): VrOverlayConfig {
  const d = defaultVrOverlayConfig();
  if (!raw || typeof raw !== "object") return d;

  return {
    widthM: clampFinite(raw.widthM, d.widthM, 0.03, 1.0),
    alpha: clampFinite(raw.alpha, d.alpha, 0.1, 1.0),
    sortOrder: clampInt(raw.sortOrder, d.sortOrder, 0, 10_000),
    mountPreset: clampMountPreset(raw.mountPreset, d.mountPreset),
    coexistenceMode:
      raw.coexistenceMode === "stackedOffset"
        ? "stackedOffset"
        : "exclusiveTab",
    customOffset: normalizeCustomOffsetConfig(raw.customOffset, d.customOffset),
    watchGesture: normalizeWatchGestureConfig(raw.watchGesture, d.watchGesture),
    touch: normalizeTouchConfig(raw.touch, d.touch),
    extraExternalKeys: normalizeExtraExternalKeys(raw.extraExternalKeys),
    autoEvadeExternal:
      typeof raw.autoEvadeExternal === "boolean"
        ? raw.autoEvadeExternal
        : d.autoEvadeExternal,
    evadeSortOrderBoost: clampInt(
      raw.evadeSortOrderBoost,
      d.evadeSortOrderBoost,
      0,
      10_000,
    ),
    diagnosticsEnabled:
      typeof raw.diagnosticsEnabled === "boolean"
        ? raw.diagnosticsEnabled
        : d.diagnosticsEnabled,
    placement: raw.placement === "headLocked" ? "headLocked" : "wrist",
    headLocked: normalizeHeadLockedConfig(raw.headLocked, d.headLocked),
    maxUploadHz: normalizeMaxUploadHz(raw.maxUploadHz),
  };
}

/** 停止状態の既定ランタイムステータスを生成する */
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

function resolvePanelDestinationLabel(
  rawLabel: string,
  hasPlan: boolean,
  transitLine: string | undefined,
): string {
  if (transitLine) {
    return `${rawLabel || "目的地"} (${transitLine})`;
  }
  if (rawLabel) return rawLabel;
  return hasPlan ? "ルート案内中" : "目的地未設定";
}

function resolvePanelHeadingAndSpeed(
  pos: NavigatorVrPanelInput["currentPosition"],
): { headingDeg: number | null; speedKmh: number | null } {
  const headingDeg =
    pos && pos.yawDeg !== undefined && Number.isFinite(pos.yawDeg)
      ? Math.round(((pos.yawDeg % 360) + 360) % 360)
      : null;
  const speedKmh =
    pos && Number.isFinite(pos.speedMps)
      ? Math.round(pos.speedMps * 3.6)
      : null;
  return { headingDeg, speedKmh };
}

function resolvePanelMapCaption(
  isOffRoute: boolean,
  rawCaption: string | null | undefined,
): string | null {
  if (isOffRoute && rawCaption?.trim() === "ルート逸脱中") {
    return null;
  }
  return rawCaption ?? null;
}

/** 現在のナビ状態から Rust 側 VR パネル同期ペイロードを組み立てる */
export function buildNavigatorVrPanelState(
  input: NavigatorVrPanelInput,
): NavigatorVrPanelState {
  const plan = input.routePlan;
  const progress = input.routeProgress;
  const nextStep = plan
    ? (plan.steps[progress?.nextStepIndex ?? 0] ?? plan.steps[0] ?? null)
    : null;

  const nextInstruction = buildNextTurnLabel({
    plan,
    progress,
    instruction: nextStep?.instruction ?? null,
    distanceToStepM: progress
      ? progress.distanceToNextStepM
      : (nextStep?.distanceM ?? null),
    oscListening: input.oscListening,
  });

  const destinationLabel = resolvePanelDestinationLabel(
    input.destinationLabel,
    plan !== null,
    nextStep?.transitLineName?.trim(),
  );
  const remainingDistanceText = plan
    ? formatDistanceM(
        progress ? progress.remainingDistanceM : plan.totalDistanceM,
      )
    : "--";
  const etaText = plan
    ? formatDurationSec(estimateRemainingDurationSec(plan, progress))
    : "--";
  const { headingDeg, speedKmh } = resolvePanelHeadingAndSpeed(
    input.currentPosition,
  );
  const isOffRoute = Boolean(progress?.isOffRoute);

  return {
    nextInstruction,
    destinationLabel,
    remainingDistanceText,
    etaText,
    travelMode: input.travelMode,
    orientationMode: input.orientationMode,
    headingDeg,
    headingCalibrated: Boolean(input.currentPosition?.headingCalibrated),
    speedKmh,
    oscConnected: input.oscListening,
    hasRoute: plan !== null,
    canReroute: input.canReroute,
    isOffRoute,
    isArrived: Boolean(progress?.isArrived),
    mapCaption: resolvePanelMapCaption(isOffRoute, input.mapCaption),
  };
}

/** 現在の視界固定設定から対応する配置プリセット識別子を返す */
export function resolveHeadLockedPlacementOptionId(
  headLocked: Pick<VrHeadLockedConfig, "side" | "infoPosition">,
): VrHeadLockedPlacementOptionId {
  if (headLocked.infoPosition === "oppositeSide") return "opposite";
  if (headLocked.side === "left") return "left";
  return "rightInline";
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

/** VR オーバーレイを開始する */
export async function startVrOverlay(
  config: VrOverlayConfig,
): Promise<VrOverlayStatus> {
  if (typeof __IS_TAURI_BUILD__ === "boolean" && !__IS_TAURI_BUILD__) {
    throw new Error(TAURI_ONLY_ERROR_MESSAGE);
  }
  if (!IS_TAURI) throw new Error(TAURI_ONLY_ERROR_MESSAGE);
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<VrOverlayStatus>("start_vr_overlay", { config });
}

/** VR オーバーレイを停止する */
export async function stopVrOverlay(): Promise<VrOverlayStatus> {
  if (typeof __IS_TAURI_BUILD__ === "boolean" && !__IS_TAURI_BUILD__) {
    throw new Error(TAURI_ONLY_ERROR_MESSAGE);
  }
  if (!IS_TAURI) throw new Error(TAURI_ONLY_ERROR_MESSAGE);
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<VrOverlayStatus>("stop_vr_overlay");
}

/** VR オーバーレイ設定を更新する */
export async function updateVrOverlayConfig(
  config: VrOverlayConfig,
): Promise<VrOverlayStatus> {
  if (typeof __IS_TAURI_BUILD__ === "boolean" && !__IS_TAURI_BUILD__) {
    return defaultVrOverlayStatus(config);
  }
  if (!IS_TAURI) return defaultVrOverlayStatus(config);
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<VrOverlayStatus>("update_vr_overlay_config", { config });
}

/** VR オーバーレイ稼働状態を取得する */
export async function getVrOverlayStatus(
  fallbackConfig: VrOverlayConfig = defaultVrOverlayConfig(),
): Promise<VrOverlayStatus> {
  if (typeof __IS_TAURI_BUILD__ === "boolean" && !__IS_TAURI_BUILD__) {
    return defaultVrOverlayStatus(fallbackConfig);
  }
  if (!IS_TAURI) {
    return defaultVrOverlayStatus(fallbackConfig);
  }
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<VrOverlayStatus>("get_vr_overlay_status");
}

/** ナビゲーション状態を Rust 側 VR パネルへ同期する */
export async function syncVrOverlayPanel(
  panel: NavigatorVrPanelState,
): Promise<void> {
  if (typeof __IS_TAURI_BUILD__ === "boolean" && !__IS_TAURI_BUILD__) return;
  if (!IS_TAURI) return;
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke<void>("sync_vr_overlay_panel", { panel });
}

/** Raw RGBA ミニマップフレームを Rust 側へ送信する */
export async function updateVrOverlayMiniMapRaw(
  payload: Uint8Array,
): Promise<void> {
  if (typeof __IS_TAURI_BUILD__ === "boolean" && !__IS_TAURI_BUILD__) return;
  if (!IS_TAURI) return;
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke<void>("update_vr_overlay_minimap_raw", payload);
}

/** VR パネルの PNG プレビュー（Data URL）を生成する */
export async function renderVrOverlayPreview(
  config?: VrOverlayConfig,
): Promise<string> {
  if (typeof __IS_TAURI_BUILD__ === "boolean" && !__IS_TAURI_BUILD__) {
    return "";
  }
  if (!IS_TAURI) return "";
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<string>("render_vr_overlay_preview", {
    config: config ?? null,
  });
}

/** 同一手の別対応アプリへアクティブタブを切り替える */
export async function switchVrOverlayPeer(targetAppId: string): Promise<void> {
  if (typeof __IS_TAURI_BUILD__ === "boolean" && !__IS_TAURI_BUILD__) return;
  if (!IS_TAURI) return;
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke<void>("switch_vr_overlay_peer", { targetAppId });
}

/** VR オーバーレイ状態更新イベントを購読する */
export async function listenVrOverlayStatus(
  handler: (status: VrOverlayStatus) => void,
): Promise<() => void> {
  if (typeof __IS_TAURI_BUILD__ === "boolean" && !__IS_TAURI_BUILD__) {
    return () => {};
  }
  if (!IS_TAURI) return () => {};
  const { listen } = await import("@tauri-apps/api/event");
  return listen<VrOverlayStatus>(EVENT_VR_OVERLAY_STATUS, (event) => {
    handler(event.payload);
  });
}

/** VR 側タッチ操作による設定変更イベントを購読する */
export async function listenVrOverlayConfigChanged(
  handler: (config: VrOverlayConfig) => void,
): Promise<() => void> {
  if (typeof __IS_TAURI_BUILD__ === "boolean" && !__IS_TAURI_BUILD__) {
    return () => {};
  }
  if (!IS_TAURI) return () => {};
  const { listen } = await import("@tauri-apps/api/event");
  return listen<VrOverlayConfig>(EVENT_VR_OVERLAY_CONFIG_CHANGED, (event) => {
    handler(event.payload);
  });
}

function buildNextTurnLabel(params: {
  plan: RoutePlan | null;
  progress: RouteProgress | null;
  instruction: string | null;
  distanceToStepM: number | null;
  oscListening: boolean;
}): string {
  const { plan, progress, instruction, distanceToStepM, oscListening } = params;
  if (!plan) {
    return oscListening ? "現在地マップ" : "VRChat 位置待機中";
  }
  if (progress?.isArrived) {
    return "目的地に到着しました";
  }
  const baseText = instruction?.trim() || "経路に沿って進行";
  if (
    distanceToStepM !== null &&
    Number.isFinite(distanceToStepM) &&
    distanceToStepM > 0
  ) {
    return `${formatDistanceM(distanceToStepM)} 先 ${baseText}`;
  }
  return baseText;
}
