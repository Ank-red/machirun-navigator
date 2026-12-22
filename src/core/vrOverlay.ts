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
  MapLayerSource,
  MapOrientationMode,
  PositionSnapshot,
  RoutePlan,
  RouteProgress,
  TravelMode,
  WorldCoordinateTransform,
} from "@ankred/toolkit-machirun";

/** VR オーバーレイ状態更新イベント名 */
export const EVENT_VR_OVERLAY_STATUS = "navigator://vr-overlay-status";

/** VR 側タッチ操作による設定変更イベント名 */
export const EVENT_VR_OVERLAY_CONFIG_CHANGED =
  "navigator://vr-overlay-config-changed";

/** VR オーバーレイ操作エラーイベント名 */
export const EVENT_VR_OVERLAY_ERROR = "navigator://vr-overlay-error";

/** 配置方式ごとのミニマップ描画目標サイズ（px） */
export const VR_MINI_MAP_SIZE_BY_PLACEMENT: Record<
  PanelPlacement,
  { readonly widthPx: number; readonly heightPx: number }
> = {
  wrist: { widthPx: 464, heightPx: 471 },
  headLocked: { widthPx: 472, heightPx: 340 },
};

/** 手首表示時に共存タブ欄（ピア 2 件以上）を確保した際のミニマップ描画高さ（px） */
export const VR_WRIST_MINI_MAP_WITH_TABS_HEIGHT_PX = 417;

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

/** パネル配置方式（左手首 / 視界固定） */
export type PanelPlacement = "wrist" | "headLocked";

/** マウントプリセット種別 */
export type MountPreset =
  "leftInnerWrist" | "leftForearm" | "leftBackHand" | "rightInnerWrist";

/** 視界固定配置プリセットの識別子 */
export type VrHeadLockedPlacementOptionId = "opposite" | "rightInline" | "left";

/** 共存モード種別 */
export type CoexistenceMode = "exclusiveTab" | "stackedOffset";

/** 視界固定時の置き方設定 */
export interface VrHeadLockedConfig {
  /** 基準となる視界の側（`oppositeSide` 時は情報欄がこの反対側へ配置される） */
  readonly side: "left" | "right";
  /** 情報欄の配置位置（既定 `"oppositeSide"`） */
  readonly infoPosition: "above" | "below" | "oppositeSide" | "hidden";
  /** 正面からの水平角度（度、0〜60） */
  readonly horizontalAngleDeg: number;
  /** 正面からの垂直角度（度、-45〜45） */
  readonly verticalAngleDeg: number;
  /** 目からパネルまでの距離（メートル、0.3〜3.0） */
  readonly distanceM: number;
  /** ボタン群の横幅（メートル） */
  readonly buttonsWidthM: number;
  /** 情報欄の横幅（メートル） */
  readonly infoWidthM: number;
  /** 非ホバー時ボタン不透明度（0.1〜1.0） */
  readonly idleAlpha: number;
  /** 情報欄不透明度（0.1〜1.0） */
  readonly infoAlpha: number;
  /** 操作を許可する手 */
  readonly pointerHand: "either" | "left" | "right";
  /** 光線最大距離（メートル、0.3〜3.0） */
  readonly rayMaxDistanceM: number;
}

/** 装着位置微調整オフセット */
export interface VrCustomOffset {
  /** ローカル X オフセット（メートル） */
  readonly xM: number;
  /** ローカル Y オフセット（メートル） */
  readonly yM: number;
  /** ローカル Z オフセット（メートル） */
  readonly zM: number;
  /** X 軸回転オフセット（度） */
  readonly pitchDeg: number;
  /** Y 軸回転オフセット（度） */
  readonly yawDeg: number;
  /** Z 軸回転オフセット（度） */
  readonly rollDeg: number;
}

/** 腕時計チラ見ジェスチャー設定 */
export interface VrWatchGestureConfig {
  /** ジェスチャー表示連動の有効フラグ */
  readonly enabled: boolean;
  /** 表示開始の法線角度上限（度） */
  readonly showNormalAngleDeg: number;
  /** 非表示化の法線角度しきい値（度） */
  readonly hideNormalAngleDeg: number;
  /** 表示開始の視線角度上限（度） */
  readonly showGazeAngleDeg: number;
  /** 非表示化の視線角度しきい値（度） */
  readonly hideGazeAngleDeg: number;
  /** 有効最小距離（メートル） */
  readonly minDistanceM: number;
  /** 有効最大距離（メートル） */
  readonly maxDistanceM: number;
}

/** 光線ポインタ操作判定設定 */
export interface VrTouchConfig {
  /** 光線最大距離（メートル） */
  readonly rayMaxDistanceM: number;
  /** 連続押下防止時間（ミリ秒） */
  readonly debounceMs: number;
  /** 振動パルス時間（マイクロ秒） */
  readonly hapticPulseUs: number;
  /** 光線起点オフセット（メートル、X/Y/Z） */
  readonly pointerOffsetM: [number, number, number];
}

/** VR オーバーレイ動作設定 */
export interface VrOverlayConfig {
  /** 手首パネル横幅（メートル） */
  readonly widthM: number;
  /** パネル不透明度（0.1〜1.0） */
  readonly alpha: number;
  /** 描画優先度 */
  readonly sortOrder: number;
  /** 手首装着プリセット */
  readonly mountPreset: MountPreset;
  /** 同一手ピアの共存方式 */
  readonly coexistenceMode: CoexistenceMode;
  /** 装着位置微調整 */
  readonly customOffset: VrCustomOffset;
  /** 腕時計チラ見ジェスチャー設定 */
  readonly watchGesture: VrWatchGestureConfig;
  /** 光線ポインタ設定 */
  readonly touch: VrTouchConfig;
  /** 任意フォントパス */
  readonly fontPath: string | null;
  /** 任意 OpenVR DLL パス */
  readonly openvrDllPath: string | null;
  /** ピア調停ディレクトリ上書き */
  readonly peerDir: string | null;
  /** 追加の外部競合検知キー一覧 */
  readonly extraExternalKeys: string[];
  /** 外部競合時の自動退避有効フラグ */
  readonly autoEvadeExternal: boolean;
  /** 外部競合時の描画優先度加算値 */
  readonly evadeSortOrderBoost: number;
  /** 診断モード有効フラグ */
  readonly diagnosticsEnabled: boolean;
  /** 診断ログ出力先パス */
  readonly diagnosticsLogPath: string | null;
  /** パネル配置方式（既定 `"wrist"`） */
  readonly placement: PanelPlacement;
  /** 視界固定配置設定 */
  readonly headLocked: VrHeadLockedConfig;
}

/** 同一手の対応ピア情報 */
export interface VrOverlayPeerInfo {
  /** アプリ識別子 */
  readonly appId: string;
  /** 正式表示名 */
  readonly displayName: string;
  /** タブ用短縮名 */
  readonly shortLabel: string;
  /** アクセント色（`#RRGGBB`） */
  readonly accentHex: string;
  /** 装着対象の手 */
  readonly hand: "left" | "right";
  /** 装着プリセット */
  readonly mountPreset: MountPreset;
  /** プロセス ID */
  readonly pid: number;
  /** 最終更新時刻（UNIX ミリ秒） */
  readonly updatedAtMs: number;
}

/** VR オーバーレイの現在ランタイム状態 */
export interface VrOverlayStatus {
  /** 稼働／待機中フラグ */
  readonly running: boolean;
  /** SteamVR 接続済みフラグ */
  readonly steamvrConnected: boolean;
  /** バックエンド表示名 */
  readonly backendName: string;
  /** 実表示中フラグ */
  readonly visible: boolean;
  /** アクティブピアであるか */
  readonly isActivePeer: boolean;
  /** アクティブピア ID */
  readonly activePeerId: string | null;
  /** 検出ピア一覧 */
  readonly peers: VrOverlayPeerInfo[];
  /** 検出外部競合一覧 */
  readonly externalConflicts: string[];
  /** ホバー中ボタン ID */
  readonly hoveredButtonId: string | null;
  /** 設定上の装着プリセット */
  readonly mountPreset: MountPreset;
  /** 退避適用後の実効装着プリセット */
  readonly effectiveMountPreset?: MountPreset;
  /** 自動退避適用中フラグ */
  readonly autoEvaded?: boolean;
  /** 現在の共存方式 */
  readonly coexistenceMode: CoexistenceMode;
  /** 診断サマリ文字列 */
  readonly diagnosticsSummary?: string | null;
  /** 直近エラー／待機案内文 */
  readonly lastError: string | null;
}

/** Rust 側 VR パネル描画へ同期するナビ表示状態 */
export interface NavigatorVrPanelState {
  /** 次案内の指示文（タイトル） */
  readonly nextInstruction: string;
  /** 目的地または路線名の補足 */
  readonly destinationLabel: string;
  /** 残り距離の表示文字列（例: `"1.2 km"`） */
  readonly remainingDistanceText: string;
  /** 予想所要時間の表示文字列（例: `"約 3 分"`） */
  readonly etaText: string;
  /** 移動モード */
  readonly travelMode: TravelMode;
  /** 地図回転モード */
  readonly orientationMode: MapOrientationMode;
  /** 進行方位角（度、0〜360） */
  readonly headingDeg: number | null;
  /** 方位自動補正確立済みフラグ */
  readonly headingCalibrated: boolean;
  /** 現在速度（km/h） */
  readonly speedKmh: number | null;
  /** OSC 受信待機・接続中フラグ */
  readonly oscConnected: boolean;
  /** 経路案内中フラグ */
  readonly hasRoute: boolean;
  /** 再検索可能フラグ */
  readonly canReroute: boolean;
  /** ルート逸脱中フラグ */
  readonly isOffRoute: boolean;
  /** 目的地到着済みフラグ */
  readonly isArrived: boolean;
  /** ミニマップ PNG Base64 文字列（Data URL 接頭辞なし、省略可） */
  readonly mapPngBase64?: string | null;
  /** 地図画像上部に重ねる短いキャプション（省略可） */
  readonly mapCaption?: string | null;
}

/** VR パネル状態構築の入力 */
export interface NavigatorVrPanelInput {
  /** 案内中の経路計画 */
  readonly routePlan: RoutePlan | null;
  /** 最新の経路進行状況 */
  readonly routeProgress: RouteProgress | null;
  /** 目的地表示ラベル */
  readonly destinationLabel: string;
  /** 現在の移動モード */
  readonly travelMode: TravelMode;
  /** 現在の地図回転モード */
  readonly orientationMode: MapOrientationMode;
  /** 最新の現在地スナップショット */
  readonly currentPosition: PositionSnapshot | null;
  /** OSC 受信待機・接続中フラグ */
  readonly oscListening: boolean;
  /** 再検索可能フラグ */
  readonly canReroute: boolean;
  /** 埋め込みミニマップ PNG Base64（省略可） */
  readonly mapPngBase64?: string | null;
  /** 地図上部キャプション（省略可） */
  readonly mapCaption?: string | null;
}

/** ミニマップ再描画キャッシュキー生成の入力 */
export interface VrMiniMapRenderKeyInput {
  /** パネル配置方式 */
  readonly placement: PanelPlacement;
  /** 地図回転モード（北が上 / 進行方向が上） */
  readonly orientationMode: MapOrientationMode;
  /** 描画目標サイズ（px） */
  readonly size: { readonly widthPx: number; readonly heightPx: number };
  /** 現在の地図レイヤー配列 */
  readonly layers: readonly MapLayerSource[];
  /** ワールド⇔地理座標変換 */
  readonly transform: WorldCoordinateTransform;
  /** 案内中の経路計画 */
  readonly routePlan: RoutePlan | null;
  /** 最新の経路進行状況 */
  readonly routeProgress: RouteProgress | null;
  /** 最新の現在地スナップショット */
  readonly currentPosition: PositionSnapshot | null;
  /** 現在地未取得時の地図中心座標 */
  readonly mapCenter: { readonly lon: number; readonly lat: number };
}

/**
 * 既定の VR オーバーレイ動作設定を生成する
 *
 * 視界固定時は Driver の右側操作群と分離するため、既定値を
 * `side: "right", infoPosition: "oppositeSide"`（左視界側）とする。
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

  const nextInstruction = buildNextTurnLabel(
    plan,
    progress,
    nextStep?.instruction ?? null,
    progress ? progress.distanceToNextStepM : (nextStep?.distanceM ?? null),
    input.oscListening,
  );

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
    mapPngBase64: input.mapPngBase64 ?? null,
    mapCaption: input.mapCaption ?? null,
  };
}

/**
 * パネル配置方式と共存ピア数に対応するミニマップ描画サイズ（px）を返す
 *
 * 手首表示では共存ピアが 2 件以上あると上部タブ欄が確保されるため、
 * 描画高さを `417px`（通常時 `471px`）へ切り替える。
 */
export function resolveVrMiniMapSize(
  placement: PanelPlacement,
  peerCount: number = 0,
): {
  readonly widthPx: number;
  readonly heightPx: number;
} {
  if (placement === "wrist") {
    return {
      widthPx: VR_MINI_MAP_SIZE_BY_PLACEMENT.wrist.widthPx,
      heightPx:
        peerCount >= 2
          ? VR_WRIST_MINI_MAP_WITH_TABS_HEIGHT_PX
          : VR_MINI_MAP_SIZE_BY_PLACEMENT.wrist.heightPx,
    };
  }
  return VR_MINI_MAP_SIZE_BY_PLACEMENT[placement];
}

/**
 * ミニマップ再描画の要否判定に使うキャッシュキーを生成する
 */
export function buildVrMiniMapRenderKey(
  input: VrMiniMapRenderKeyInput,
): string {
  const layerSig = input.layers
    .map(
      (layer) =>
        `${layer.entry.id}:${layer.visible ? 1 : 0}:${layer.collection.features.length}`,
    )
    .join(",");
  const posSig = input.currentPosition
    ? `p:${input.currentPosition.x.toFixed(1)},${input.currentPosition.z.toFixed(1)},${Math.round(input.currentPosition.yawDeg ?? 0)},${Math.round(input.currentPosition.speedMps * 10)}`
    : `c:${input.mapCenter.lon.toFixed(5)},${input.mapCenter.lat.toFixed(5)}`;
  const routeSig = input.routePlan
    ? `r:${input.routePlan.edgeIds.join(".")}:${Math.round(input.routePlan.totalDistanceM)}:${input.routeProgress?.nextStepIndex ?? -1}:${Math.round(input.routeProgress?.remainingDistanceM ?? -1)}`
    : "r:none";
  const transformSig = `${input.transform.originLon.toFixed(5)},${input.transform.originLat.toFixed(5)}`;
  return `${input.placement}|${input.orientationMode}|${input.size.widthPx}x${input.size.heightPx}|${posSig}|${routeSig}|${layerSig}|${transformSig}`;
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

function buildNextTurnLabel(
  plan: RoutePlan | null,
  progress: RouteProgress | null,
  instruction: string | null,
  distanceToStepM: number | null,
  oscListening: boolean,
): string {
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
