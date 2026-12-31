/** OSC 受信購読（単調非減少 ms 時刻優先）およびテレメトリ送信結果フィードバック補助 */

import type {
  PositionSample,
  PositionSnapshot,
} from "@ankred/toolkit-machirun";
import type { TelemetryFlushResult } from "@ankred/toolkit-machirun/cloud";
import { CameraPoseMotionDetector } from "@ankred/toolkit-machirun/position";
import type { OscPoseEvent } from "./types.ts";

/** 手動フラッシュ結果として UI に表示する通知／エラー文言 */
export interface TelemetryFlushFeedback {
  readonly notice: string;
  readonly error: string;
}

/** OSC 受信イベントから平滑化済みスナップショットをテレメトリへ渡す購読オプション */
export interface OscPoseSubscriptionOptions {
  readonly subscribe: (
    onPose: (event: OscPoseEvent) => void,
  ) => Promise<() => void>;
  readonly pushSample: (sample: PositionSample) => PositionSnapshot;
  readonly recordSnapshot: (snapshot: PositionSnapshot) => boolean;
  readonly onRecorded?: () => void;
  readonly isDisposed: () => boolean;
  readonly onUnlistenReady: (unlisten: () => void) => void;
  readonly nowMs?: () => number;
}

/** 構造化 `TelemetryFlushResult` から誤解のない UI メッセージを解決する */
export function resolveTelemetryFlushFeedback(
  result: TelemetryFlushResult,
  lastErrorMessage: string = "",
): TelemetryFlushFeedback {
  switch (result.status) {
    case "sent":
      return { notice: "匿名移動ログを送信しました。", error: "" };
    case "disabled":
      return {
        notice: "",
        error: "先に匿名移動ログの送信を有効にしてください。",
      };
    case "standby":
      return {
        notice:
          "他の起動中アプリが代表して移動ログを送信しているため、重複送信を自動待機中です。",
        error: "",
      };
    case "empty":
      return { notice: "送信待ちの移動ログはありません。", error: "" };
    case "busy":
      return { notice: "現在、別の送信処理を実行中です。", error: "" };
    case "server-disabled":
      return {
        notice:
          "現在、サーバー側で移動ログの受け付けを停止しています（データは保持しています）。",
        error: "",
      };
    case "rejected":
      return {
        notice: "",
        error:
          "形式不正またはサイズ超過のバッチを隔離破棄しました。次のログから送信を継続します。",
      };
    case "disposed":
      return { notice: "", error: "" };
    case "invalid-config":
    case "error": {
      const detail =
        result.error instanceof Error
          ? `移動ログの送信に失敗しました: ${result.error.message}`
          : lastErrorMessage.trim() || "移動ログの送信に失敗しました。";
      return { notice: "", error: detail };
    }
  }
}

/** OSC イベントから単調非減少 ms タイムスタンプを優先解決する */
export function resolveOscEventTimestampMs(
  event: OscPoseEvent,
  nowFn: () => number = Date.now,
): number {
  if (
    typeof event.receivedAtMs === "number" &&
    Number.isFinite(event.receivedAtMs) &&
    event.receivedAtMs > 0
  ) {
    return event.receivedAtMs;
  }
  const parsed = Date.parse(event.receivedAt);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : nowFn();
}

function toOscPositionSample(
  event: OscPoseEvent,
  timestampMs: number,
  motionDetector: CameraPoseMotionDetector,
): PositionSample {
  const assessment = motionDetector.pushPose({
    timestampMs,
    x: event.pose.x,
    y: event.pose.y,
    z: event.pose.z,
    rxDeg: event.pose.rx,
    ryDeg: event.pose.ry,
    rzDeg: event.pose.rz,
  });
  const remYaw = event.pose.ry % 360;
  const rawYawDeg = remYaw < 0 ? remYaw + 360 : remYaw;
  const hasSummaryScore =
    assessment.motionHint !== undefined || assessment.vehicleScore > 0;
  return {
    timestampMs,
    x: event.pose.x,
    y: event.pose.y,
    z: event.pose.z,
    pitchDeg: event.pose.rx,
    yawDeg: rawYawDeg,
    rawYawDeg,
    rollDeg: event.pose.rz,
    source: "osc",
    ...(assessment.motionHint ? { motionHint: assessment.motionHint } : {}),
    ...(hasSummaryScore ? { vehicleScore: assessment.vehicleScore } : {}),
  };
}

/** OSC 位置購読を `disposed` ガード付きで登録し、平滑化・方位補正済み `PositionSnapshot` をテレメトリへ記録する */
export async function attachOscPoseTelemetrySubscription(
  options: OscPoseSubscriptionOptions,
): Promise<void> {
  const nowFn = options.nowMs ?? Date.now;
  const motionDetector = new CameraPoseMotionDetector();
  const unlisten = await options.subscribe((event) => {
    if (options.isDisposed()) return;
    const timestampMs = resolveOscEventTimestampMs(event, nowFn);
    const sample = toOscPositionSample(event, timestampMs, motionDetector);
    const snapshot = options.pushSample(sample);
    if (options.recordSnapshot(snapshot)) {
      options.onRecorded?.();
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
