/** デスクトップ（Tauri）専用状態管理：OSC 受信・設定永続化・E2EE テレメトリ送信・自動アップデート */

import { CloudTelemetrySender } from "@ankred/toolkit-machirun/cloud";
import { PositionTracker } from "@ankred/toolkit-machirun/position";
import type {
  PositionSnapshot,
  WorldCoordinateTransform,
} from "@ankred/toolkit-machirun";
import {
  CLOUD_TELEMETRY_ENDPOINT_URL,
  CLOUD_TELEMETRY_PUBKEY_URL,
} from "../core/cloudConfig.ts";
import {
  getOscStatus,
  loadStoredOscConfig,
  resetOscTrackingState,
  saveStoredOscConfig,
  shouldSyncOscConfigFromStatus,
  startOscListener,
  stopOscListener,
  subscribeOscPose,
  subscribeOscStatus,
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
  OscRelayRole,
  OscStatus,
  UpdateProgressEvent,
  UpdateScope,
} from "../core/types.ts";
import { checkAllUpdates, downloadAndInstallUpdate } from "../core/updater.ts";
import { mapState } from "./mapState.svelte.ts";
import { routeState } from "./routeState.svelte.ts";

const TELEMETRY_OPT_IN_STORAGE_KEY = "machirun_navigator_telemetry_opt_in";
const TELEMETRY_FLUSH_INTERVAL_MS = 60_000;

let positionTracker = new PositionTracker();
let oscAutoStartEnabled = false;

const initialOscConfig = loadStoredOscConfig();
oscAutoStartEnabled = initialOscConfig.autoStart;

interface DesktopReactiveState {
  oscHost: string;
  oscPort: number;
  oscListening: boolean;
  oscRelayRole: OscRelayRole;
  oscError: string;
  latestPosition: PositionSnapshot | null;
  telemetryOptedIn: boolean;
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
  oscHost: initialOscConfig.host,
  oscPort: initialOscConfig.port,
  oscListening: false,
  oscRelayRole: "stopped",
  oscError: "",
  latestPosition: null,

  telemetryOptedIn: false,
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
  requireEncryption: true,
  collectorOptions: {
    minDistanceM: 5,
    bucketDurationMs: 60_000,
    maxBufferSize: 500,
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

function applyOscStatusSnapshot(status: OscStatus): void {
  if (shouldSyncOscConfigFromStatus(status)) {
    desktopState.oscHost = status.host;
    desktopState.oscPort = status.recvPort;
  }
  desktopState.oscListening = status.isListening;
  desktopState.oscRelayRole = status.relayRole;
}

function persistCurrentOscConfig(
  autoStart: boolean = oscAutoStartEnabled,
): void {
  oscAutoStartEnabled = autoStart;
  saveStoredOscConfig({
    host: desktopState.oscHost,
    port: desktopState.oscPort,
    autoStart,
  });
}

/** 現在の OSC 接続ホスト・ポートを即時 `localStorage` へ永続化する */
export function persistOscConnectionFields(): void {
  if (!IS_TAURI_BUILD || !IS_TAURI) return;
  persistCurrentOscConfig(oscAutoStartEnabled);
}

/**
 * Tauri 起動時に OSC 購読・テレメトリ復元・座標変換／境界 `$effect` 追従・自動更新確認を初期化する
 */
export function initializeDesktopServices(): () => void {
  if (!IS_TAURI_BUILD || !IS_TAURI) return () => {};

  let disposed = false;

  const savedOscConfig = loadStoredOscConfig();
  oscAutoStartEnabled = savedOscConfig.autoStart;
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

  void getOscStatus()
    .then((status) => {
      if (disposed || !status) return;
      applyOscStatusSnapshot(status);
      if (!status.isListening && savedOscConfig.autoStart) {
        void handleStartOsc();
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
  const portCheck = validateOscPort(desktopState.oscPort);
  if (!portCheck.ok) {
    desktopState.oscError = portCheck.error;
    return;
  }
  desktopState.oscPort = portCheck.port;
  persistCurrentOscConfig(true);
  try {
    const status = await startOscListener({
      host: desktopState.oscHost,
      recvPort: portCheck.port,
    });
    applyOscStatusSnapshot(status);
    persistCurrentOscConfig(true);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    desktopState.oscError = message;
    desktopState.oscListening = false;
    desktopState.oscRelayRole = /他のアプリケーション|競合|占有/.test(message)
      ? "conflict"
      : "stopped";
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
    desktopState.oscRelayRole =
      status?.relayRole ?? (desktopState.oscListening ? "leader" : "stopped");
    if (!desktopState.oscListening) {
      resetOscTrackingState(positionTracker, () => {
        desktopState.latestPosition = null;
        routeState.applyCurrentPositionSnapshot(null);
      });
    }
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
    ? "匿名移動ログの送信を有効にしました（60 秒ごとに自動送信します）。"
    : "匿名移動ログの送信を停止し、未送信データを破棄しました。";
}

/** 未送信の匿名移動ログを今すぐクラウドへ送信する */
export async function flushTelemetryNow(): Promise<void> {
  if (!IS_TAURI_BUILD || !IS_TAURI || desktopState.telemetryBusy) return;
  desktopState.telemetryNotice = "";
  desktopState.telemetryError = "";

  desktopState.telemetryBusy = true;
  try {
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
