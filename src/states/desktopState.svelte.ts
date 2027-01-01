/** デスクトップ（Tauri）専用状態管理：OSC 受信・設定永続化・E2EE テレメトリ送信（単一オーナー調停）・自動アップデート */

import type {
  PositionSnapshot,
  WorldCoordinateTransform,
} from "@ankred/toolkit-machirun";
import { CloudTelemetrySender } from "@ankred/toolkit-machirun/cloud";
import { PositionTracker } from "@ankred/toolkit-machirun/position";
import {
  CLOUD_TELEMETRY_ENDPOINT_URL,
  CLOUD_TELEMETRY_PUBKEY_URL,
} from "../core/cloudConfig.ts";
import {
  getOscStatus,
  getSharedOscConfig,
  loadStoredOscConfig,
  resetOscTrackingState,
  saveSharedOscConfig,
  saveStoredOscConfig,
  shouldSyncOscConfigFromStatus,
  startOscListener,
  stopOscListener,
  subscribeOscPose,
  subscribeOscStatus,
  syncTelemetryOwnership,
  validateOscHost,
  validateOscPort,
} from "../core/oscBridge.ts";
import {
  IS_TAURI,
  IS_TAURI_BUILD,
  readStorageBoolean,
  writeStorageBoolean,
} from "../core/platform.ts";
import {
  attachOscPoseTelemetrySubscription,
  resolveTelemetryFlushFeedback,
} from "../core/telemetryService.ts";
import type {
  AvailableUpdateInfo,
  OscBindMode,
  OscRelayRole,
  OscStatus,
  TelemetryOwnerRole,
  UpdateProgressEvent,
  UpdateScope,
} from "../core/types.ts";
import { checkAllUpdates, downloadAndInstallUpdate } from "../core/updater.ts";
import { mapState } from "./mapState.svelte.ts";
import { routeState } from "./routeState.svelte.ts";

const TELEMETRY_OPT_IN_STORAGE_KEY = "machirun_navigator_telemetry_opt_in";
const TELEMETRY_FLUSH_INTERVAL_MS = 300_000;
const TELEMETRY_FLUSH_THRESHOLD_COUNT = 1_500;
const TELEMETRY_BUCKET_DURATION_MS = 300_000;
const TELEMETRY_MAX_BUFFER_SIZE = 60_000;
const TELEMETRY_OWNERSHIP_POLL_INTERVAL_MS = 2_000;

let positionTracker = new PositionTracker();
let oscAutoStartEnabled = false;

const initialOscConfig = loadStoredOscConfig();
oscAutoStartEnabled = initialOscConfig.autoStart;

interface DesktopReactiveState {
  oscMode: OscBindMode;
  oscHost: string;
  oscPort: number;
  oscBoundPort: number | null;
  oscListening: boolean;
  oscRelayRole: OscRelayRole;
  oscError: string;
  latestPosition: PositionSnapshot | null;
  telemetryOptedIn: boolean;
  telemetryOwnerRole: TelemetryOwnerRole;
  telemetryOwnerName: string | null;
  telemetryBufferedCount: number;
  telemetryNotice: string;
  telemetryError: string;
  telemetryBusy: boolean;
  availableUpdate: AvailableUpdateInfo | null;
  availableMajorUpdate: AvailableUpdateInfo | null;
  isUpdating: boolean;
  updateProgress: number;
  updateProgressEvent: UpdateProgressEvent | null;
  updateError: string;
}

/** Tauri デスクトップ専用リアクティブ状態 */
export const desktopState = $state<DesktopReactiveState>({
  oscMode: initialOscConfig.mode,
  oscHost: initialOscConfig.host,
  oscPort: initialOscConfig.port,
  oscBoundPort: null,
  oscListening: false,
  oscRelayRole: "stopped",
  oscError: "",
  latestPosition: null,

  telemetryOptedIn: false,
  telemetryOwnerRole: "disabled",
  telemetryOwnerName: null,
  telemetryBufferedCount: 0,
  telemetryNotice: "",
  telemetryError: "",
  telemetryBusy: false,

  availableUpdate: null,
  availableMajorUpdate: null,
  isUpdating: false,
  updateProgress: 0,
  updateProgressEvent: null,
  updateError: "",
});

const telemetrySender = new CloudTelemetrySender({
  endpointUrl: CLOUD_TELEMETRY_ENDPOINT_URL,
  publicKeyUrl: CLOUD_TELEMETRY_PUBKEY_URL,
  autoFlush: true,
  flushIntervalMs: TELEMETRY_FLUSH_INTERVAL_MS,
  flushThresholdCount: TELEMETRY_FLUSH_THRESHOLD_COUNT,
  requireEncryption: true,
  collectorOptions: {
    bucketDurationMs: TELEMETRY_BUCKET_DURATION_MS,
    maxBufferSize: TELEMETRY_MAX_BUFFER_SIZE,
  },
  onBufferChange: (count) => {
    desktopState.telemetryBufferedCount = count;
  },
  onError: (err) => {
    desktopState.telemetryError =
      err instanceof Error
        ? `移動ログの送信に失敗しました: ${err.message}`
        : "移動ログの送信に失敗しました。";
  },
});

let unlistenPose: (() => void) | null = null;
let unlistenOscStatus: (() => void) | null = null;
let unsubTracker: (() => void) | null = null;
let lastBoundTransform: WorldCoordinateTransform | null = null;

function bindPositionTracker(
  coordinateTransform: WorldCoordinateTransform,
): void {
  if (lastBoundTransform === coordinateTransform && unsubTracker) return;
  lastBoundTransform = coordinateTransform;
  unsubTracker?.();
  positionTracker = new PositionTracker({ coordinateTransform });
  unsubTracker = positionTracker.subscribe((snapshot) => {
    desktopState.latestPosition = snapshot;
    routeState.applyCurrentPositionSnapshot(snapshot);
  }, false);
}

async function refreshTelemetryOwnership(): Promise<void> {
  if (!IS_TAURI_BUILD || !IS_TAURI) return;
  try {
    const status = await syncTelemetryOwnership(desktopState.telemetryOptedIn);
    if (!status) return;
    desktopState.telemetryOwnerRole = status.role;
    desktopState.telemetryOwnerName = status.ownerDisplayName;
    telemetrySender.setSuspendedByPeer(status.role === "standby");
    desktopState.telemetryBufferedCount = telemetrySender.bufferedCount;
  } catch {
    // ネイティブ応答待ちの過渡エラー時は直近状態を保持する
  }
}

function applyOscStatusSnapshot(status: OscStatus): void {
  if (shouldSyncOscConfigFromStatus(status)) {
    if (status.mode) {
      desktopState.oscMode = status.mode;
    }
    desktopState.oscHost = status.host;
    desktopState.oscPort = status.recvPort;
  }
  desktopState.oscListening = status.isListening;
  desktopState.oscBoundPort = status.isListening
    ? (status.boundPort ?? null)
    : null;
  desktopState.oscRelayRole = status.relayRole;
  void refreshTelemetryOwnership();
}

function persistCurrentOscConfig(
  autoStart: boolean = oscAutoStartEnabled,
  syncSharedFile: boolean = true,
): void {
  const hostCheck = validateOscHost(desktopState.oscHost);
  const portCheck = validateOscPort(desktopState.oscPort);
  if (!hostCheck.ok || !portCheck.ok) {
    return;
  }
  oscAutoStartEnabled = autoStart;
  desktopState.oscHost = hostCheck.host;
  desktopState.oscPort = portCheck.port;
  saveStoredOscConfig({
    mode: desktopState.oscMode,
    host: hostCheck.host,
    port: portCheck.port,
    autoStart,
  });
  if (syncSharedFile && IS_TAURI_BUILD && IS_TAURI) {
    void saveSharedOscConfig({
      mode: desktopState.oscMode,
      host: hostCheck.host,
      recvPort: portCheck.port,
    }).catch(() => {});
  }
}

/** OSC ポート割当方式（自動空きポート／固定ポート共有）を切り替えて永続化する */
export function setOscBindMode(mode: OscBindMode): void {
  if (!IS_TAURI_BUILD || !IS_TAURI || desktopState.oscListening) return;
  desktopState.oscMode = mode;
  persistCurrentOscConfig(oscAutoStartEnabled);
}

/** 現在の OSC 接続モード・ホスト・ポートを即時永続化する */
export function persistOscConnectionFields(): void {
  if (!IS_TAURI_BUILD || !IS_TAURI) return;
  persistCurrentOscConfig(oscAutoStartEnabled);
}

/** Tauri 起動時に OSC 購読・テレメトリ復元・単一オーナー調停・座標変換／境界 `$effect` 追従・自動更新確認を初期化する */
export function initializeDesktopServices(): () => void {
  if (!IS_TAURI_BUILD || !IS_TAURI) return () => {};

  let disposed = false;

  const savedOscConfig = loadStoredOscConfig();
  oscAutoStartEnabled = savedOscConfig.autoStart;
  desktopState.oscMode = savedOscConfig.mode;
  desktopState.oscHost = savedOscConfig.host;
  desktopState.oscPort = savedOscConfig.port;

  const savedOptIn = readStorageBoolean(TELEMETRY_OPT_IN_STORAGE_KEY, false);
  telemetrySender.setEnabled(savedOptIn);
  desktopState.telemetryOptedIn = telemetrySender.enabled;
  desktopState.telemetryBufferedCount = telemetrySender.bufferedCount;

  const stopReactiveSync = $effect.root(() => {
    $effect(() => {
      bindPositionTracker(mapState.coordinateTransform);
    });
    $effect(() => {
      telemetrySender.setValidBounds(mapState.validBounds3D);
    });
  });

  const ownershipInterval = setInterval(() => {
    if (!disposed) {
      void refreshTelemetryOwnership();
    }
  }, TELEMETRY_OWNERSHIP_POLL_INTERVAL_MS);

  void Promise.all([getOscStatus(), getSharedOscConfig()])
    .then(([status, sharedCfg]) => {
      if (disposed) return;
      if (sharedCfg && (!status || !status.isListening)) {
        desktopState.oscMode = sharedCfg.mode ?? savedOscConfig.mode;
        desktopState.oscHost = sharedCfg.host;
        desktopState.oscPort = sharedCfg.recvPort;
        persistCurrentOscConfig(savedOscConfig.autoStart, false);
      }
      if (status) {
        applyOscStatusSnapshot(status);
        if (!status.isListening && savedOscConfig.autoStart) {
          void handleStartOsc();
        }
      } else {
        void refreshTelemetryOwnership();
      }
    })
    .catch(() => {});

  void subscribeOscStatus((status) => {
    if (disposed) return;
    applyOscStatusSnapshot(status);
  })
    .then((unlisten) => {
      if (disposed) unlisten();
      else unlistenOscStatus = unlisten;
    })
    .catch(() => {});

  void attachOscPoseTelemetrySubscription({
    subscribe: subscribeOscPose,
    pushSample: (sample) => positionTracker.pushSample(sample),
    recordSnapshot: (snapshot) => telemetrySender.recordSample(snapshot),
    isDisposed: () => disposed,
    onUnlistenReady: (unlisten) => {
      unlistenPose = unlisten;
    },
  }).catch(() => {});

  void checkAllUpdates()
    .then((outcome) => {
      if (disposed || outcome.stale) return;
      desktopState.availableUpdate = outcome.summary.sameMajor;
      desktopState.availableMajorUpdate = outcome.summary.majorUpgrade;
    })
    .catch(() => {});

  return () => {
    disposed = true;
    clearInterval(ownershipInterval);
    stopReactiveSync();
    unlistenPose?.();
    unlistenPose = null;
    unlistenOscStatus?.();
    unlistenOscStatus = null;
    unsubTracker?.();
    unsubTracker = null;
    lastBoundTransform = null;
    telemetrySender.dispose();
  };
}

/** VRChat OSC ループバック受信を開始する */
export async function handleStartOsc(): Promise<void> {
  if (!IS_TAURI_BUILD || !IS_TAURI) return;
  desktopState.oscError = "";
  const hostCheck = validateOscHost(desktopState.oscHost);
  if (!hostCheck.ok) {
    desktopState.oscError = hostCheck.error;
    return;
  }
  const portCheck = validateOscPort(desktopState.oscPort);
  if (!portCheck.ok) {
    desktopState.oscError = portCheck.error;
    return;
  }
  desktopState.oscHost = hostCheck.host;
  desktopState.oscPort = portCheck.port;
  persistCurrentOscConfig(true);
  try {
    const status = await startOscListener({
      mode: desktopState.oscMode,
      host: hostCheck.host,
      recvPort: portCheck.port,
    });
    applyOscStatusSnapshot(status);
    persistCurrentOscConfig(true, false);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    desktopState.oscError = message;
    desktopState.oscListening = false;
    desktopState.oscBoundPort = null;
    desktopState.oscRelayRole = /他のアプリケーション|競合|占有/.test(message)
      ? "conflict"
      : "stopped";
    void refreshTelemetryOwnership();
  }
}

/** VRChat OSC 受信を停止し、位置トラッカーと現在地表示をクリアする */
export async function handleStopOsc(): Promise<void> {
  if (!IS_TAURI_BUILD || !IS_TAURI) return;
  desktopState.oscError = "";
  persistCurrentOscConfig(false);
  try {
    const status = await stopOscListener();
    desktopState.oscListening = status?.isListening ?? false;
    desktopState.oscBoundPort = desktopState.oscListening
      ? (status?.boundPort ?? null)
      : null;
    desktopState.oscRelayRole =
      status?.relayRole ?? (desktopState.oscListening ? "leader" : "stopped");
    if (!desktopState.oscListening) {
      resetOscTrackingState(positionTracker, () => {
        desktopState.latestPosition = null;
        routeState.applyCurrentPositionSnapshot(null);
      });
    }
    void refreshTelemetryOwnership();
  } catch (err) {
    desktopState.oscError = err instanceof Error ? err.message : String(err);
  }
}

/** 匿名移動ログ送信の同意状態を切り替える（OFF 時に未送信バッファを即時破棄） */
export function setTelemetryOptIn(enabled: boolean): void {
  if (!IS_TAURI_BUILD || !IS_TAURI) return;
  desktopState.telemetryNotice = "";
  desktopState.telemetryError = "";
  writeStorageBoolean(TELEMETRY_OPT_IN_STORAGE_KEY, enabled);
  telemetrySender.setEnabled(enabled);
  desktopState.telemetryOptedIn = telemetrySender.enabled;
  desktopState.telemetryBufferedCount = telemetrySender.bufferedCount;
  desktopState.telemetryNotice = enabled
    ? "匿名移動ログの送信を有効にしました（5 分ごとに自動送信します）。"
    : "匿名移動ログの送信を停止し、未送信データを破棄しました。";
  void refreshTelemetryOwnership();
}

/** 未送信の匿名移動ログを今すぐクラウドへ送信する */
export async function flushTelemetryNow(): Promise<void> {
  if (!IS_TAURI_BUILD || !IS_TAURI || desktopState.telemetryBusy) return;
  desktopState.telemetryNotice = "";
  desktopState.telemetryError = "";

  desktopState.telemetryBusy = true;
  try {
    await refreshTelemetryOwnership();
    const result = await telemetrySender.flushWithStatus();
    desktopState.telemetryBufferedCount = telemetrySender.bufferedCount;
    if (result.status === "disabled" && !telemetrySender.enabled) {
      desktopState.telemetryError =
        "先に匿名移動ログの送信を有効にしてください。";
      return;
    }
    const feedback = resolveTelemetryFlushFeedback(
      result,
      desktopState.telemetryError,
    );
    desktopState.telemetryNotice = feedback.notice;
    desktopState.telemetryError = feedback.error;
  } finally {
    desktopState.telemetryBusy = false;
  }
}

/** アップデート適用処理（同一メジャーまたは大型） */
export async function applyDesktopUpdate(
  scope: UpdateScope = "same-major",
): Promise<void> {
  if (!IS_TAURI_BUILD || !IS_TAURI || desktopState.isUpdating) return;
  desktopState.isUpdating = true;
  desktopState.updateError = "";
  desktopState.updateProgress = 0;
  desktopState.updateProgressEvent = {
    downloadedBytes: 0,
    totalBytes: null,
    percent: 0,
  };
  try {
    await downloadAndInstallUpdate((progress) => {
      desktopState.updateProgress = progress.percent;
      desktopState.updateProgressEvent = progress;
    }, scope);
  } catch (err) {
    desktopState.updateError = err instanceof Error ? err.message : String(err);
    desktopState.isUpdating = false;
  }
}
