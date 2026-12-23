/** オプトイン式 E2EE 移動ログ収集・封筒書き出し／送信サービス（既定 Fail-Closed） */

import { invoke } from "@tauri-apps/api/core";
import { CameraPoseMotionDetector } from "@ankred/toolkit-machirun/position";
import { TelemetryCollector } from "@ankred/toolkit-machirun/telemetry";
import type {
  EncryptedTelemetryEnvelope,
  PositionSample,
  PositionSnapshot,
  TelemetryPublicKeyConfig,
} from "@ankred/toolkit-machirun";
import { IS_TAURI } from "./platform.ts";
import type { OscPoseEvent } from "./types.ts";

/** `CloudTelemetrySender` の内部定期タイマーを抑止し、外部ライフサイクルで制御するための上限間隔（ms） */
export const TELEMETRY_INTERNAL_FLUSH_DISABLED_MS = 2_147_483_647;

/** 手動フラッシュ結果から表示メッセージを決定するための入力状態 */
export interface TelemetryFlushFeedbackInput {
  /** `flush()` が 1 件以上の未送信バッチ送信を完了したか */
  readonly sent: boolean;
  /** 現在の送信有効状態（`telemetrySender.enabled`） */
  readonly enabled: boolean;
  /** 現在の未送信バッファ件数（`telemetrySender.bufferedCount`） */
  readonly bufferedCount: number;
  /** 既に保持している直近のエラーメッセージ（空文字なら未発生） */
  readonly errorMessage: string;
}

/** 手動フラッシュ結果として UI に表示する通知／エラー文言 */
export interface TelemetryFlushFeedback {
  /** 正常案内メッセージ（不要時は空文字） */
  readonly notice: string;
  /** エラーメッセージ（不要時は空文字） */
  readonly error: string;
}

/** `CloudTelemetrySender` と互換の最小送信器インタフェース */
export interface TelemetryFlushTarget {
  /** 現在の送信有効状態 */
  readonly enabled: boolean;
  /** 現在の未送信バッファ件数 */
  readonly bufferedCount: number;
  /** 未送信バッチの送信処理 */
  flush(): Promise<boolean>;
}

/** テレメトリ定期送信・終了時ベストエフォート送信ライフサイクルのオプション */
export interface TelemetryLifecycleOptions {
  /** 対象送信器 */
  readonly sender: TelemetryFlushTarget;
  /** 定期フラッシュ間隔（ミリ秒） */
  readonly flushIntervalMs: number;
  /** バッファ件数同期チェック間隔（ミリ秒） */
  readonly bufferSyncIntervalMs: number;
  /** バッファ件数更新通知先 */
  readonly onBufferedCountChange: (count: number) => void;
  /** `flush()` 成功時にエラー状態をクリアするコールバック */
  readonly onFlushSucceeded: () => void;
  /** `beforeunload` を購読するウィンドウ互換オブジェクト（省略時はグローバル `window`） */
  readonly windowTarget?: Pick<
    Window,
    "addEventListener" | "removeEventListener"
  > | null;
}

/** `createTelemetryLifecycleController` が返す制御ハンドル */
export interface TelemetryLifecycleController {
  /** 定期送信・件数同期・`beforeunload` 購読を開始し、停止・終了時送信用の関数を返す */
  start(): () => void;
  /** 進行中フラッシュを共有しながら単発送信を実行し、成功時にエラークリアを通知する */
  flush(): Promise<boolean>;
  /** 現在フラッシュ処理が進行中か */
  isFlushing(): boolean;
}

/** OSC 受信イベントから平滑化済みスナップショットをテレメトリへ渡す購読オプション */
export interface OscPoseSubscriptionOptions {
  /** OSC イベント購読関数（`subscribeOscPose` 等） */
  readonly subscribe: (
    onPose: (event: OscPoseEvent) => void,
  ) => Promise<() => void>;
  /** 位置サンプルを平滑化・方位補正してスナップショットを返す処理 */
  readonly pushSample: (sample: PositionSample) => PositionSnapshot;
  /** 補正済みスナップショットをテレメトリへ記録する処理 */
  readonly recordSnapshot: (snapshot: PositionSnapshot) => boolean;
  /** 記録採用時に最新バッファ件数を反映するコールバック */
  readonly onRecorded: () => void;
  /** 登録解除後に呼ばれた判定関数（`true` の場合は受信処理と登録を即時破棄） */
  readonly isDisposed: () => boolean;
  /** 購読登録が有効なまま解決したときに解除関数を受け取るコールバック */
  readonly onUnlistenReady: (unlisten: () => void) => void;
  /** 現在時刻取得関数（テスト用、省略時は `Date.now`） */
  readonly nowMs?: () => number;
}

/**
 * 公開鍵設定 JSON 文字列を検証・解析する
 */
export function parseTelemetryPublicKeyJson(
  rawJson: string,
): TelemetryPublicKeyConfig | null {
  const trimmed = rawJson.trim();
  if (!trimmed) return null;
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    const obj = parsed as Record<string, unknown>;
    if (
      typeof obj.keyId === "string" &&
      obj.keyId.trim().length > 0 &&
      typeof obj.publicKeyBase64Url === "string" &&
      /^[A-Za-z0-9_-]+$/.test(obj.publicKeyBase64Url)
    ) {
      return {
        keyId: obj.keyId.trim(),
        publicKeyBase64Url: obj.publicKeyBase64Url,
      };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * 暗号化済み移動ログ封筒を Tauri 保存ダイアログでローカルへ書き出す
 */
export async function exportTelemetryEnvelopeToFile(
  envelope: EncryptedTelemetryEnvelope,
): Promise<string | null> {
  if (!IS_TAURI) {
    throw new Error("移動ログ封筒の書き出しはデスクトップアプリ版専用です");
  }
  return invoke<string | null>("save_telemetry_envelope", {
    envelopeJson: JSON.stringify(envelope, null, 2),
  });
}

/**
 * 暗号化済み移動ログ封筒を HTTPS Drop Box URL へ POST 送信する
 */
export async function sendTelemetryEnvelopeToDropbox(
  endpointUrl: string,
  envelope: EncryptedTelemetryEnvelope,
): Promise<number> {
  if (!IS_TAURI) {
    throw new Error("移動ログ封筒の送信はデスクトップアプリ版専用です");
  }
  return invoke<number>("post_telemetry_envelope", {
    endpointUrl,
    envelopeJson: JSON.stringify(envelope),
  });
}

/**
 * 既定 `optedIn = false`（Fail-Closed）で移動ログ収集器を生成する
 */
export function createFailClosedTelemetryCollector(): TelemetryCollector {
  return new TelemetryCollector({
    optedIn: false,
    minDistanceM: 5,
    bucketDurationMs: 60_000,
    maxBufferSize: 500,
  });
}

/**
 * 同意済みかつデスクトップ環境の場合のみサンプルを記録する
 */
export function recordTelemetryIfAllowed(
  collector: TelemetryCollector,
  sample: PositionSample,
): boolean {
  if (!IS_TAURI || !collector.optedIn) {
    return false;
  }
  return collector.recordSample(sample);
}

/**
 * 手動テレメトリ送信の結果・状態から誤解のない案内メッセージを解決する
 */
export function resolveTelemetryFlushFeedback(
  input: TelemetryFlushFeedbackInput,
): TelemetryFlushFeedback {
  if (input.sent) {
    return {
      notice: "匿名移動ログを送信しました。",
      error: "",
    };
  }
  if (input.errorMessage.trim().length > 0) {
    return {
      notice: "",
      error: input.errorMessage,
    };
  }
  if (!input.enabled) {
    return {
      notice: "",
      error: "先に匿名移動ログの送信を有効にしてください。",
    };
  }
  if (input.bufferedCount === 0) {
    return {
      notice: "送信待ちの移動ログはありません。",
      error: "",
    };
  }
  return {
    notice:
      "現在、サーバー側で移動ログの受け付けを停止しています（データは保持しています）。",
    error: "",
  };
}

/**
 * テレメトリ定期送信・エラー自動クリア・終了時ベストエフォート送信を制御するコントローラを生成する
 *
 * 終了／アンマウント時はタイマー停止と `beforeunload` 解除を行い、
 * 有効かつ未送信データが残っている場合のみベストエフォートで `flush()` を起動する
 * （`setEnabled(false)` による無条件バッファ破棄はここでは行わない）。
 */
export function createTelemetryLifecycleController(
  options: TelemetryLifecycleOptions,
): TelemetryLifecycleController {
  let activeFlush: Promise<boolean> | null = null;

  const flush = (): Promise<boolean> => {
    if (activeFlush !== null) {
      return activeFlush;
    }
    const task = options.sender
      .flush()
      .then((sent) => {
        options.onBufferedCountChange(options.sender.bufferedCount);
        if (sent) {
          options.onFlushSucceeded();
        }
        return sent;
      })
      .finally(() => {
        activeFlush = null;
      });
    activeFlush = task;
    return task;
  };

  const flushBestEffort = (): void => {
    if (options.sender.enabled && options.sender.bufferedCount > 0) {
      void flush();
    }
  };

  const start = (): (() => void) => {
    const bufferSyncTimer = setInterval(() => {
      options.onBufferedCountChange(options.sender.bufferedCount);
    }, options.bufferSyncIntervalMs);

    const flushTimer = setInterval(() => {
      flushBestEffort();
    }, options.flushIntervalMs);

    const win =
      options.windowTarget !== undefined
        ? options.windowTarget
        : typeof window !== "undefined"
          ? window
          : null;

    const handleBeforeUnload = (): void => {
      flushBestEffort();
    };
    win?.addEventListener("beforeunload", handleBeforeUnload);

    return () => {
      clearInterval(bufferSyncTimer);
      clearInterval(flushTimer);
      win?.removeEventListener("beforeunload", handleBeforeUnload);
      flushBestEffort();
    };
  };

  return {
    start,
    flush,
    isFlushing: () => activeFlush !== null,
  };
}

/**
 * OSC 位置購読を `disposed` ガード付きで登録し、平滑化・方位補正済み `PositionSnapshot` をテレメトリへ記録する
 */
export async function attachOscPoseTelemetrySubscription(
  options: OscPoseSubscriptionOptions,
): Promise<void> {
  const nowFn = options.nowMs ?? Date.now;
  const motionDetector = new CameraPoseMotionDetector();
  const unlisten = await options.subscribe((event) => {
    if (options.isDisposed()) return;
    const timestampMs = Date.parse(event.receivedAt) || nowFn();
    const assessment = motionDetector.pushPose({
      timestampMs,
      x: event.pose.x,
      y: event.pose.y,
      z: event.pose.z,
      rxDeg: event.pose.rx,
      ryDeg: event.pose.ry,
      rzDeg: event.pose.rz,
    });
    const sample: PositionSample = {
      timestampMs,
      x: event.pose.x,
      y: event.pose.y,
      z: event.pose.z,
      pitchDeg: event.pose.rx,
      yawDeg: ((event.pose.ry % 360) + 360) % 360,
      rollDeg: event.pose.rz,
      source: "osc",
      ...(assessment.motionHint ? { motionHint: assessment.motionHint } : {}),
    };
    const snapshot = options.pushSample(sample);
    if (options.recordSnapshot(snapshot)) {
      options.onRecorded();
    }
  });

  const wrappedUnlisten = (): void => {
    motionDetector.reset();
    unlisten();
  };

  if (options.isDisposed()) {
    wrappedUnlisten();
    return;
  }
  options.onUnlistenReady(wrappedUnlisten);
}
