/** デスクトップ（Tauri）専用状態管理：OSC 受信・E2EE テレメトリ・自動アップデート */

import { PositionTracker } from "@ankred/toolkit-machirun/position";
import type { PositionSnapshot } from "@ankred/toolkit-machirun";
import {
  getOscStatus,
  startOscListener,
  stopOscListener,
  subscribeOscPose,
} from "../core/oscBridge.ts";
import { IS_TAURI } from "../core/platform.ts";
import {
  createFailClosedTelemetryCollector,
  exportTelemetryEnvelopeToFile,
  parseTelemetryPublicKeyJson,
  recordTelemetryIfAllowed,
  sendTelemetryEnvelopeToDropbox,
} from "../core/telemetryService.ts";
import type {
  AvailableUpdateInfo,
  UpdateProgressEvent,
  UpdateScope,
} from "../core/types.ts";
import { UpdaterService } from "../core/updater.ts";
import { applyCurrentPositionSnapshot } from "./navigatorState.svelte.ts";

const positionTracker = new PositionTracker();
const telemetryCollector = createFailClosedTelemetryCollector();

/** Tauri デスクトップ専用リアクティブ状態 */
export const desktopState = $state({
  // OSC 受信
  oscHost: "127.0.0.1",
  oscPort: 9001,
  oscListening: false,
  oscError: "",
  latestPosition: null as PositionSnapshot | null,

  // オプトイン E2EE 移動ログ収集（既定 false Fail-Closed）
  telemetryOptedIn: false,
  telemetryPublicKeyInput: "",
  telemetryDropboxUrl: import.meta.env.VITE_TELEMETRY_DROPBOX_URL ?? "",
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
let unsubTracker: (() => void) | null = null;

/**
 * Tauri 環境起動時に OSC イベント購読と自動アップデート確認を初期化する
 * （非 Tauri 環境では完全 No-Op）
 */
export function initializeDesktopServices(): () => void {
  if (!IS_TAURI) return () => {};

  unsubTracker = positionTracker.subscribe((snapshot) => {
    desktopState.latestPosition = snapshot;
    applyCurrentPositionSnapshot(snapshot);
  }, false);

  void getOscStatus()
    .then((status) => {
      if (!status) return;
      desktopState.oscHost = status.host;
      desktopState.oscPort = status.recvPort;
      desktopState.oscListening = status.isListening;
    })
    .catch(() => {
      // 初期状態取得失敗は無視
    });

  void subscribeOscPose((event) => {
    const sample = {
      timestampMs: Date.parse(event.receivedAt) || Date.now(),
      x: event.pose.x,
      y: event.pose.y,
      z: event.pose.z,
      yawDeg: ((event.pose.ry % 360) + 360) % 360,
      source: "osc" as const,
    };
    positionTracker.pushSample(sample);
    if (recordTelemetryIfAllowed(telemetryCollector, sample)) {
      desktopState.telemetryBufferedCount = telemetryCollector.bufferedCount;
    }
  }).then((unlisten) => {
    unlistenPose = unlisten;
  });

  void UpdaterService.checkAllUpdates().then((summary) => {
    desktopState.availableUpdate = summary.sameMajor;
    desktopState.availableMajorUpdate = summary.majorUpgrade;
  });

  return () => {
    unlistenPose?.();
    unlistenPose = null;
    unsubTracker?.();
    unsubTracker = null;
  };
}

/** OSC ループバック受信を開始する */
export async function handleStartOsc(): Promise<void> {
  if (!IS_TAURI) return;
  desktopState.oscError = "";
  try {
    const status = await startOscListener({
      host: desktopState.oscHost,
      recvPort: Number(desktopState.oscPort),
    });
    desktopState.oscHost = status.host;
    desktopState.oscPort = status.recvPort;
    desktopState.oscListening = status.isListening;
  } catch (err) {
    desktopState.oscError = err instanceof Error ? err.message : String(err);
  }
}

/** OSC 受信を停止する */
export async function handleStopOsc(): Promise<void> {
  if (!IS_TAURI) return;
  desktopState.oscError = "";
  try {
    const status = await stopOscListener();
    desktopState.oscListening = status?.isListening ?? false;
  } catch (err) {
    desktopState.oscError = err instanceof Error ? err.message : String(err);
  }
}

/** オプトイン同意状態を切り替える（OFF でバッファ即時破棄） */
export function setTelemetryOptIn(enabled: boolean): void {
  if (!IS_TAURI) return;
  desktopState.telemetryNotice = "";
  desktopState.telemetryError = "";
  telemetryCollector.setOptedIn(enabled);
  desktopState.telemetryOptedIn = telemetryCollector.optedIn;
  desktopState.telemetryBufferedCount = telemetryCollector.bufferedCount;
  if (!enabled) {
    desktopState.telemetryNotice =
      "移動ログ収集を停止し、未送信バッファを破棄しました。";
  }
}

/** 収集済み移動ログを E2EE 封筒化し、ファイル保存または HTTPS Drop Box へ送信する */
export async function flushTelemetryEnvelope(
  mode: "file" | "dropbox",
): Promise<void> {
  if (!IS_TAURI || desktopState.telemetryBusy) return;
  desktopState.telemetryNotice = "";
  desktopState.telemetryError = "";

  if (!telemetryCollector.optedIn) {
    desktopState.telemetryError =
      "先に移動ログ収集への同意を有効にしてください。";
    return;
  }

  const keyConfig = parseTelemetryPublicKeyJson(
    desktopState.telemetryPublicKeyInput,
  );
  if (!keyConfig) {
    desktopState.telemetryError =
      "有効な受信側公開鍵 JSON（keyId / publicKeyBase64Url）を入力してください。";
    return;
  }

  telemetryCollector.setRecipientKey(keyConfig);
  desktopState.telemetryBusy = true;
  try {
    const envelope = await telemetryCollector.flush();
    desktopState.telemetryBufferedCount = telemetryCollector.bufferedCount;
    if (!envelope) {
      desktopState.telemetryNotice = "送信対象の移動ログサンプルがありません。";
      return;
    }

    if (mode === "file") {
      const savedPath = await exportTelemetryEnvelopeToFile(envelope);
      desktopState.telemetryNotice = savedPath
        ? `暗号化封筒を保存しました: ${savedPath}`
        : "封筒の保存をキャンセルしました。";
    } else {
      const endpoint = desktopState.telemetryDropboxUrl.trim();
      if (!endpoint) {
        desktopState.telemetryError =
          "HTTPS Drop Box の送信先 URL を入力してください。";
        return;
      }
      const status = await sendTelemetryEnvelopeToDropbox(endpoint, envelope);
      desktopState.telemetryNotice = `暗号化封筒を送信しました (HTTP ${status})。`;
    }
  } catch (err) {
    desktopState.telemetryError =
      err instanceof Error ? err.message : String(err);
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
