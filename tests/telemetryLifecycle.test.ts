/** テレメトリ購読ガード・単調非減少 ms 時刻優先・構造化フィードバックの単体テスト */

import { describe, expect, test } from "bun:test";
import type {
  PositionSample,
  PositionSnapshot,
} from "@ankred/toolkit-machirun";
import {
  CloudTelemetrySender,
  fetchCloudMapBundle,
} from "@ankred/toolkit-machirun/cloud";
import { PositionTracker } from "@ankred/toolkit-machirun/position";
import {
  attachOscPoseTelemetrySubscription,
  resolveOscEventTimestampMs,
  resolveTelemetryFlushFeedback,
} from "../src/core/telemetryService.ts";
import type { OscPoseEvent } from "../src/core/types.ts";

function makeOscEvent(
  receivedAt: string,
  x: number,
  y: number,
  z: number,
  ry: number,
  receivedAtMs?: number,
): OscPoseEvent {
  return {
    receivedAt,
    ...(receivedAtMs !== undefined ? { receivedAtMs } : {}),
    pose: { x, y, z, rx: 0, ry, rz: 0 },
  };
}

describe("attachOscPoseTelemetrySubscription", () => {
  test("receivedAtMs が有限正数の場合は Date.parse(receivedAt) より優先する", () => {
    expect(
      resolveOscEventTimestampMs(
        makeOscEvent("2026-01-01T00:00:00.000Z", 0, 0, 0, 0, 1_700_000_000_500),
      ),
    ).toBe(1_700_000_000_500);
    expect(
      resolveOscEventTimestampMs(
        makeOscEvent("2026-01-01T00:00:01.000Z", 0, 0, 0, 0),
      ),
    ).toBe(Date.parse("2026-01-01T00:00:01.000Z"));
  });

  test("PositionTracker.pushSample の速度・方位付き PositionSnapshot をテレメトリへ記録する", async () => {
    const tracker = new PositionTracker();
    const sentBodies: string[] = [];
    const sender = new CloudTelemetrySender({
      endpointUrl: "https://example.org/v1/telemetry",
      publicKeyUrl: "https://example.org/v1/telemetry/public-key",
      autoFlush: false,
      requireEncryption: false,
      collectorOptions: {
        minDistanceM: 5,
        bucketDurationMs: 60_000,
        maxBufferSize: 50,
      },
      fetchPubKeyFn: async () => ({ enabled: true, recipientKey: null }),
      postBatchFn: async (_url, bodyJson) => {
        sentBodies.push(bodyJson);
      },
    });
    sender.setEnabled(true);

    let emitPose: ((event: OscPoseEvent) => void) | null = null;
    const capturedSnapshots: PositionSnapshot[] = [];

    await attachOscPoseTelemetrySubscription({
      subscribe: async (onPose) => {
        emitPose = onPose;
        return () => {};
      },
      pushSample: (sample: PositionSample) => tracker.pushSample(sample),
      recordSnapshot: (snapshot) => {
        capturedSnapshots.push(snapshot);
        return sender.recordSample(snapshot);
      },
      isDisposed: () => false,
      onUnlistenReady: () => {},
    });

    emitPose!(
      makeOscEvent("2026-01-01T00:00:00.000Z", 0, 0, 0, 0, 1_700_000_000_000),
    );
    emitPose!(
      makeOscEvent(
        "2026-01-01T00:00:02.000Z",
        0,
        0,
        10,
        -10,
        1_700_000_002_000,
      ),
    );

    expect(capturedSnapshots.length).toBe(2);
    expect(capturedSnapshots[1]?.speedMps).toBeGreaterThan(0);
    expect(sender.bufferedCount).toBe(2);

    const res = await sender.flushWithStatus();
    expect(res.status).toBe("sent");
    expect(sentBodies.length).toBe(1);
    sender.dispose();
  });

  test("購読解決前にアンマウントされた場合は即 unlisten() し、解決後のイベントも無視する", async () => {
    let disposed = false;
    const resolveHolder: { fn: ((unlisten: () => void) => void) | null } = {
      fn: null,
    };
    let unlistenCalled = 0;
    let unlistenReadyCalled = 0;

    const pending = attachOscPoseTelemetrySubscription({
      subscribe: () =>
        new Promise((resolve) => {
          resolveHolder.fn = resolve;
        }),
      pushSample: (sample) => ({ ...sample, speedMps: 0, sampleCount: 1 }),
      recordSnapshot: () => true,
      isDisposed: () => disposed,
      onUnlistenReady: () => {
        unlistenReadyCalled += 1;
      },
    });

    disposed = true;
    resolveHolder.fn?.(() => {
      unlistenCalled += 1;
    });
    await pending;

    expect(unlistenCalled).toBe(1);
    expect(unlistenReadyCalled).toBe(0);
  });

  test("6DoF OSC 姿勢列から vehicle / foot の motionHint を推定し伝播する", async () => {
    const tracker = new PositionTracker();
    let emitPose: ((event: OscPoseEvent) => void) | null = null;
    const snapshots: PositionSnapshot[] = [];

    await attachOscPoseTelemetrySubscription({
      subscribe: async (onPose) => {
        emitPose = onPose;
        return () => {};
      },
      pushSample: (sample) => tracker.pushSample(sample),
      recordSnapshot: (snapshot) => {
        snapshots.push(snapshot);
        return true;
      },
      isDisposed: () => false,
      onUnlistenReady: () => {},
    });

    for (let i = 0; i < 6; i += 1) {
      const ms = 1_700_000_000_000 + i * 200;
      emitPose!({
        receivedAt: new Date(ms).toISOString(),
        receivedAtMs: ms,
        pose: {
          x: 0,
          y: i % 2 === 0 ? 0.0 : 0.02,
          z: i * 2.0,
          rx: 0.5,
          ry: 2.4,
          rz: i % 2 === 0 ? -0.4 : 0.4,
        },
      });
    }
    expect(snapshots[0]?.vehicleScore).toBeUndefined();
    expect(snapshots[0]?.rawYawDeg).toBeCloseTo(2.4, 5);
    expect(snapshots.at(-1)?.motionHint).toBe("vehicle");
    expect(snapshots.at(-1)?.rawYawDeg).toBeCloseTo(2.4, 5);
    expect(snapshots.at(-1)?.vehicleScore).toBeGreaterThanOrEqual(0.6);
  });
});

describe("resolveTelemetryFlushFeedback", () => {
  test("全ステータスで誤解のないメッセージを返す", () => {
    expect(
      resolveTelemetryFlushFeedback({
        status: "sent",
        sentBatches: 1,
        rejectedBatches: 0,
      }).notice,
    ).toBe("匿名移動ログを送信しました。");

    expect(
      resolveTelemetryFlushFeedback({
        status: "busy",
        sentBatches: 0,
        rejectedBatches: 0,
      }).notice,
    ).toBe("現在、別の送信処理を実行中です。");

    expect(
      resolveTelemetryFlushFeedback({
        status: "standby",
        sentBatches: 0,
        rejectedBatches: 0,
      }).notice,
    ).toContain("他の起動中アプリ");

    expect(
      resolveTelemetryFlushFeedback({
        status: "rejected",
        sentBatches: 0,
        rejectedBatches: 1,
      }).error,
    ).toContain("隔離破棄");

    expect(
      resolveTelemetryFlushFeedback({
        status: "server-disabled",
        sentBatches: 0,
        rejectedBatches: 0,
      }).notice,
    ).toContain("受け付けを停止");

    expect(
      resolveTelemetryFlushFeedback({
        status: "error",
        sentBatches: 0,
        rejectedBatches: 0,
        error: new Error("HTTP 500"),
      }).error,
    ).toContain("HTTP 500");
  });
});

describe("fetchCloudMapBundle bustCache contract", () => {
  const catalogUrl = "https://maps.example.org/catalog.json";
  const manifestUrl = "https://maps.example.org/world/manifest.json";
  const roadLayerUrl = "https://maps.example.org/world/roads.geojson";

  function makeMockFetch(
    calls: Array<{ url: string; cache: RequestCache | undefined }>,
  ): typeof fetch {
    return (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : input.toString();
      calls.push({ url, cache: init?.cache });
      const base = url.split("?")[0];
      if (base === catalogUrl) {
        return new Response(
          JSON.stringify({
            schemaVersion: 1,
            generatedAt: "2026-01-01T00:00:00Z",
            defaultWorldId: "town",
            worlds: [{ id: "town", name: "町", manifestUrl }],
          }),
          { status: 200 },
        );
      }
      if (base === manifestUrl) {
        return new Response(
          JSON.stringify({
            schemaVersion: 2,
            generatedAt: "2026-01-01T00:00:00Z",
            dataVersion: "v20260101",
            layers: [
              {
                id: "roads",
                name: "道路",
                category: "road",
                url: roadLayerUrl,
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (base === roadLayerUrl) {
        return new Response(
          JSON.stringify({ type: "FeatureCollection", features: [] }),
          { status: 200 },
        );
      }
      return new Response("Not Found", { status: 404 });
    }) as typeof fetch;
  }

  test("bustCache: true 指定時は全リクエストへ _cb クエリと cache: no-store を付与する", async () => {
    const calls: Array<{ url: string; cache: RequestCache | undefined }> = [];
    await fetchCloudMapBundle({
      catalogUrl,
      bustCache: true,
      fetchFn: makeMockFetch(calls),
    });
    expect(calls.length).toBe(3);
    for (const call of calls) {
      expect(call.url).toContain("_cb=");
      expect(call.cache).toBe("no-store");
    }
  });
});
