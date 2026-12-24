/** デスクトップ（Tauri）専用状態管理：OSC 受信・設定永続化・リレー状態・クラウド匿名移動ログ送信・自動アップデート */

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
  readStorageBoolean,
  writeStorageBoolean,
} from "../core/platform.ts";
import {
  attachOscPoseTelemetrySubscription,
  createTelemetryLifecycleController,
  resolveTelemetryFlushFeedback,
  TELEMETRY_INTERNAL_FLUSH_DISABLED_MS,
} from "../core/telemetryService.ts";
import type {
  AvailableUpdateInfo,
  OscRelayRole,
  OscStatus,
  UpdateProgressEvent,
  UpdateScope,
} from "../core/types.ts";
import { UpdaterService } from "../core/updater.ts";
import {
  applyCurrentPositionSnapshot,
  onCoordinateTransformChange,
  onValidWorldBoundsChange,
} from "./navigatorState.svelte.ts";

const TELEMETRY_OPT_IN_STORAGE_KEY = "machirun_navigator_telemetry_opt_in";
const TELEMETRY_FLUSH_INTERVAL_MS = 60_000;
const BUFFER_SYNC_INTERVAL_MS = 5_000;

let positionTracker = new PositionTracker();
let oscAutoStartEnabled = false;

const initialOscConfig = loadStoredOscConfig();
oscAutoStartEnabled = initialOscConfig.autoStart;

const telemetrySender = new CloudTelemetrySender({
  endpointUrl: CLOUD_TELEMETRY_ENDPOINT_URL,
  publicKeyUrl: CLOUD_TELEMETRY_PUBKEY_URL,
  flushIntervalMs: TELEMETRY_INTERNAL_FLUSH_DISABLED_MS,
  requireEncryption: true,
  collectorOptions: {
    minDistanceM: 5,
    bucketDurationMs: 60_000,
    maxBufferSize: 500,
  },
  onError: (err) => {
    desktopState.telemetryError =
      err instanceof Error
        ? `移動ログの送信に失敗しました: ${err.message}`
        : "移動ログの送信に失敗しました。";
  },
});

const telemetryLifecycle = createTelemetryLifecycleController({
  sender: telemetrySender,
  flushIntervalMs: TELEMETRY_FLUSH_INTERVAL_MS,
  bufferSyncIntervalMs: BUFFER_SYNC_INTERVAL_MS,
  onBufferedCountChange: (count) => {
    desktopState.telemetryBufferedCount = count;
  },
  onFlushSucceeded: () => {
    desktopState.telemetryError = "";
  },
});

/** Tauri デスクトップ専用リアクティブ状態 */
export const desktopState = $state({
  // OSC 受信・リレー状態
  oscHost: initialOscConfig.host,
  oscPort: initialOscConfig.port,
  oscListening: false,
  oscRelayRole: "stopped" as OscRelayRole,
  oscError: "",
  latestPosition: null as PositionSnapshot | null,

  // オプトイン匿名移動ログ送信（既定 false Fail-Closed、localStorage 永続化）
  telemetryOptedIn: false,
  telemetryBufferedCount: 0,
  telemetryNotice: "",
  telemetryError: "",
  telemetryBusy: false,

  // 自動アップデート
  availableUpdate: null as AvailableUpdateInfo | null,
  availableMajorUpdate: null as AvailableUpdateInfo | null,
  isUpdating: false,
  updateProgress: 0,
  updateProgressEvent: null as UpdateProgressEvent | null,
  updateError: "",
});

let unlistenPose: (() => void) | null = null;
let unlistenOscStatus: (() => void) | null = null;
let unsubTracker: (() => void) | null = null;
let unsubTransform: (() => void) | null = null;
let unsubBounds: (() => void) | null = null;

function bindPositionTracker(
  coordinateTransform?: WorldCoordinateTransform,
): void {
  unsubTracker?.();
  positionTracker = new PositionTracker(
    coordinateTransform ? { coordinateTransform } : undefined,
  );
  unsubTracker = positionTracker.subscribe((snapshot) => {
    desktopState.latestPosition = snapshot;
    applyCurrentPositionSnapshot(snapshot);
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

/**
 * 現在の OSC 接続ホスト・ポートを即時 `localStorage` へ永続化する
 */
export function persistOscConnectionFields(): void {
  if (!IS_TAURI) return;
  persistCurrentOscConfig(oscAutoStartEnabled);
}

/**
 * Tauri 環境起動時に OSC イベント購読・保存済み設定復元・自動開始・テレメトリ復元・自動アップデート確認を初期化する
 * （非 Tauri 環境では完全 No-Op）
 */
export function initializeDesktopServices(): () => void {
  if (!IS_TAURI) return () => {};

  let disposed = false;

  const savedOscConfig = loadStoredOscConfig();
  oscAutoStartEnabled = savedOscConfig.autoStart;
  desktopState.oscHost = savedOscConfig.host;
  desktopState.oscPort = savedOscConfig.port;

  const savedOptIn = readStorageBoolean(TELEMETRY_OPT_IN_STORAGE_KEY, false);
  telemetrySender.setEnabled(savedOptIn);
  desktopState.telemetryOptedIn = telemetrySender.enabled;
  desktopState.telemetryBufferedCount = telemetrySender.bufferedCount;

  const stopTelemetryLifecycle = telemetryLifecycle.start();

  unsubTransform = onCoordinateTransformChange((transform) => {
    bindPositionTracker(transform);
  });
  unsubBounds = onValidWorldBoundsChange((bounds) => {
    telemetrySender.setValidBounds(bounds);
  });

  void getOscStatus()
    .then((status) => {
      if (disposed || !status) return;
      applyOscStatusSnapshot(status);
      if (!status.isListening && savedOscConfig.autoStart) {
        void handleStartOsc();
      }
    })
    .catch(() => {
      // 初期状態取得失敗時は保存済み設定を維持
    });

  void subscribeOscStatus((status) => {
    if (disposed) return;
    applyOscStatusSnapshot(status);
  })
    .then((unlisten) => {
      if (disposed) {
        unlisten();
      } else {
        unlistenOscStatus = unlisten;
      }
    })
    .catch(() => {
      // 状態通知購読失敗は無視
    });

  void attachOscPoseTelemetrySubscription({
    subscribe: subscribeOscPose,
    pushSample: (sample) => positionTracker.pushSample(sample),
    recordSnapshot: (snapshot) => telemetrySender.recordSample(snapshot),
    onRecorded: () => {
      desktopState.telemetryBufferedCount = telemetrySender.bufferedCount;
    },
    isDisposed: () => disposed,
    onUnlistenReady: (unlisten) => {
      unlistenPose = unlisten;
    },
  }).catch(() => {
    // OSC 購読登録失敗は無視
  });

  void UpdaterService.checkAllUpdates().then((summary) => {
    if (disposed) return;
    desktopState.availableUpdate = summary.sameMajor;
    desktopState.availableMajorUpdate = summary.majorUpgrade;
  });

  return () => {
    disposed = true;
    stopTelemetryLifecycle();
    unlistenPose?.();
    unlistenPose = null;
    unlistenOscStatus?.();
    unlistenOscStatus = null;
    unsubTransform?.();
    unsubTransform = null;
    unsubBounds?.();
    unsubBounds = null;
    unsubTracker?.();
    unsubTracker = null;
  };
}

/** VRChat OSC ループバック受信（Leader / Follower リレー）を開始する */
export async function handleStartOsc(): Promise<void> {
  if (!IS_TAURI) return;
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
  if (!IS_TAURI) return;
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
        applyCurrentPositionSnapshot(null);
      });
    }
  } catch (err) {
    desktopState.oscError = err instanceof Error ? err.message : String(err);
  }
}

/** 匿名移動ログ送信の同意状態を切り替える（OFF 時に未送信バッファを即時破棄） */
export function setTelemetryOptIn(enabled: boolean): void {
  if (!IS_TAURI) return;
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
  if (!IS_TAURI || desktopState.telemetryBusy) return;
  desktopState.telemetryNotice = "";

  if (!telemetrySender.enabled) {
    desktopState.telemetryError =
      "先に匿名移動ログの送信を有効にしてください。";
    return;
  }
  if (telemetrySender.bufferedCount === 0) {
    desktopState.telemetryError = "";
    desktopState.telemetryNotice = "送信待ちの移動ログはありません。";
    return;
  }

  if (!telemetryLifecycle.isFlushing()) {
    desktopState.telemetryError = "";
  }
  desktopState.telemetryBusy = true;
  try {
    const sent = await telemetryLifecycle.flush();
    desktopState.telemetryBufferedCount = telemetrySender.bufferedCount;
    if (!sent && !telemetrySender.enabled && !desktopState.telemetryError) {
      // 送信途中でユーザーが明示的に OFF にした場合は、setTelemetryOptIn(false) の案内を維持する
      return;
    }
    const feedback = resolveTelemetryFlushFeedback({
      sent,
      enabled: telemetrySender.enabled,
      bufferedCount: telemetrySender.bufferedCount,
      errorMessage: desktopState.telemetryError,
    });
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
  if (!IS_TAURI || desktopState.isUpdating) return;
  desktopState.isUpdating = true;
  desktopState.updateError = "";
  desktopState.updateProgress = 0;
  desktopState.updateProgressEvent = {
    downloadedBytes: 0,
    totalBytes: null,
    percent: 0,
  };
  try {
    await UpdaterService.downloadAndInstall((progress) => {
      desktopState.updateProgress = progress.percent;
      desktopState.updateProgressEvent = progress;
    }, scope);
  } catch (err) {
    desktopState.updateError = err instanceof Error ? err.message : String(err);
    desktopState.isUpdating = false;
  }
}
