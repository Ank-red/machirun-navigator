/** テレメトリ送信ライフサイクル・OSC 購読ガード・速度付き記録・キャッシュ無効化取得の単体テスト */

import { describe, expect, test } from "bun:test";
import {
  CloudTelemetrySender,
  fetchCloudMapBundle,
} from "@ankred/toolkit-machirun/cloud";
import { PositionTracker } from "@ankred/toolkit-machirun/position";
import type {
  PositionSample,
  PositionSnapshot,
} from "@ankred/toolkit-machirun";
import {
  attachOscPoseTelemetrySubscription,
  createTelemetryLifecycleController,
  resolveTelemetryFlushFeedback,
  TELEMETRY_INTERNAL_FLUSH_DISABLED_MS,
} from "../src/core/telemetryService.ts";
import type { OscPoseEvent } from "../src/core/types.ts";

class FakeWindowTarget {
  readonly listeners = new Map<string, Set<() => void>>();

  addEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject,
  ): void {
    const fn = listener as () => void;
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(fn);
  }

  removeEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject,
  ): void {
    this.listeners.get(type)?.delete(listener as () => void);
  }

  dispatch(type: string): void {
    for (const listener of this.listeners.get(type) ?? []) {
      listener();
    }
  }

  listenerCount(type: string): number {
    return this.listeners.get(type)?.size ?? 0;
  }
}

function makeOscEvent(
  receivedAt: string,
  x: number,
  y: number,
  z: number,
  ry: number,
): OscPoseEvent {
  return {
    receivedAt,
    pose: { x, y, z, rx: 0, ry, rz: 0 },
  };
}

describe("attachOscPoseTelemetrySubscription", () => {
  test("PositionTracker.pushSample が返した速度・方位付き PositionSnapshot をテレメトリへ記録する", async () => {
    const tracker = new PositionTracker();
    const sentBodies: string[] = [];
    const sender = new CloudTelemetrySender({
      endpointUrl: "https://example.org/v1/telemetry",
      publicKeyUrl: "https://example.org/v1/telemetry/public-key",
      flushIntervalMs: TELEMETRY_INTERNAL_FLUSH_DISABLED_MS,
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
    let recordedCount = 0;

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
      onRecorded: () => {
        recordedCount += 1;
      },
      isDisposed: () => false,
      onUnlistenReady: () => {},
    });

    emitPose!(makeOscEvent("2026-01-01T00:00:00.000Z", 0, 0, 0, 0));
    emitPose!(makeOscEvent("2026-01-01T00:00:02.000Z", 0, 0, 10, -10));

    expect(capturedSnapshots.length).toBe(2);
    expect(capturedSnapshots[1]?.speedMps).toBeGreaterThan(0);
    expect(recordedCount).toBe(2);
    expect(sender.bufferedCount).toBe(2);

    const flushed = await sender.flush();
    expect(flushed).toBe(true);
    expect(sentBodies.length).toBe(1);
    const decoded = JSON.parse(sentBodies[0]!) as {
      mode: string;
      payload: { samples: Array<{ speedMps?: number; yawDeg?: number }> };
    };
    expect(decoded.mode).toBe("plain-v1");
    expect(decoded.payload.samples[1]?.speedMps).toBeGreaterThan(0);
    expect(decoded.payload.samples[1]?.yawDeg).toBe(
      Math.round(capturedSnapshots[1]!.yawDeg!),
    );

    sender.dispose();
  });

  test("購読解決前にアンマウントされた場合は即 unlisten() し、解決後のイベントも無視する", async () => {
    let disposed = false;
    let resolveSubscribe: ((unlisten: () => void) => void) | null = null;
    let unlistenCalled = 0;
    let unlistenReadyCalled = 0;

    const pending = attachOscPoseTelemetrySubscription({
      subscribe: () =>
        new Promise((resolve) => {
          resolveSubscribe = resolve;
        }),
      pushSample: (sample) => ({ ...sample, speedMps: 0, sampleCount: 1 }),
      recordSnapshot: () => true,
      onRecorded: () => {},
      isDisposed: () => disposed,
      onUnlistenReady: () => {
        unlistenReadyCalled += 1;
      },
    });

    disposed = true;
    resolveSubscribe!(() => {
      unlistenCalled += 1;
    });
    await pending;

    expect(unlistenCalled).toBe(1);
    expect(unlistenReadyCalled).toBe(0);

    let emitLate: ((event: OscPoseEvent) => void) | null = null;
    let pushCalled = 0;
    let activeDisposed = false;

    await attachOscPoseTelemetrySubscription({
      subscribe: async (onPose) => {
        emitLate = onPose;
        return () => {};
      },
      pushSample: (sample) => {
        pushCalled += 1;
        return { ...sample, speedMps: 0, sampleCount: 1 };
      },
      recordSnapshot: () => true,
      onRecorded: () => {},
      isDisposed: () => activeDisposed,
      onUnlistenReady: () => {},
    });

    activeDisposed = true;
    emitLate!(makeOscEvent("2026-01-01T00:00:05.000Z", 10, 0, 10, 90));
    expect(pushCalled).toBe(0);
  });

  test("6DoF OSC 姿勢列から vehicle / foot の motionHint を推定しスナップショットと送信バッチへ伝播する", async () => {
    const tracker = new PositionTracker();
    const sentBodies: string[] = [];
    const sender = new CloudTelemetrySender({
      endpointUrl: "https://example.org/v1/telemetry",
      publicKeyUrl: "https://example.org/v1/telemetry/public-key",
      flushIntervalMs: TELEMETRY_INTERNAL_FLUSH_DISABLED_MS,
      requireEncryption: false,
      collectorOptions: {
        minDistanceM: 1,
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
    let disposeSub: (() => void) | null = null;
    const snapshots: PositionSnapshot[] = [];

    await attachOscPoseTelemetrySubscription({
      subscribe: async (onPose) => {
        emitPose = onPose;
        return () => {};
      },
      pushSample: (sample) => tracker.pushSample(sample),
      recordSnapshot: (snapshot) => {
        snapshots.push(snapshot);
        return sender.recordSample(snapshot);
      },
      onRecorded: () => {},
      isDisposed: () => false,
      onUnlistenReady: (unlisten) => {
        disposeSub = unlisten;
      },
    });

    // 車両相当: 10 m/s 直進（+Z）、進行方向と一致するヨー角 0°、ロール微振動
    for (let i = 0; i < 6; i += 1) {
      const ts = new Date(1_700_000_000_000 + i * 200).toISOString();
      emitPose!({
        receivedAt: ts,
        pose: {
          x: 0,
          y: i % 2 === 0 ? 0.0 : 0.02,
          z: i * 2.0,
          rx: 0.5,
          ry: 0,
          rz: i % 2 === 0 ? -0.4 : 0.4,
        },
      });
    }
    expect(snapshots.at(-1)?.motionHint).toBe("vehicle");
    expect(snapshots.at(-1)?.pitchDeg).toBe(0.5);

    // 購読解除後に再登録し、検出器のヒステリシスがリセットされた状態で徒歩相当を投入
    disposeSub!();
    await attachOscPoseTelemetrySubscription({
      subscribe: async (onPose) => {
        emitPose = onPose;
        return () => {};
      },
      pushSample: (sample) => tracker.pushSample(sample),
      recordSnapshot: (snapshot) => {
        snapshots.push(snapshot);
        return sender.recordSample(snapshot);
      },
      onRecorded: () => {},
      isDisposed: () => false,
      onUnlistenReady: (unlisten) => {
        disposeSub = unlisten;
      },
    });

    // 徒歩相当: 1.5 m/s の横移動（+Z 移動に対してカメラ向き ry=90°）
    for (let i = 0; i < 6; i += 1) {
      const ts = new Date(1_700_000_010_000 + i * 200).toISOString();
      emitPose!({
        receivedAt: ts,
        pose: { x: 0, y: 0, z: i * 0.3, rx: 0, ry: 90, rz: 0 },
      });
    }
    expect(snapshots.at(-1)?.motionHint).toBe("foot");
    expect(await sender.flush()).toBe(true);
    const decoded = JSON.parse(sentBodies[0]!) as {
      payload: { samples: Array<{ motionHint?: string }> };
    };
    const hints = decoded.payload.samples.map((s) => s.motionHint);
    expect(hints).toContain("vehicle");
    expect(hints).toContain("foot");
    disposeSub!();
    sender.dispose();
  });
});

describe("createTelemetryLifecycleController", () => {
  test("flush 成功時にエラークリア通知を行い、失敗時はクリアしない", async () => {
    let shouldSucceed = false;
    let flushCalls = 0;
    let clearCalls = 0;
    const counts: number[] = [];
    const sender = {
      enabled: true,
      bufferedCount: 3,
      flush: async () => {
        flushCalls += 1;
        if (shouldSucceed) {
          sender.bufferedCount = 0;
          return true;
        }
        return false;
      },
    };

    const controller = createTelemetryLifecycleController({
      sender,
      flushIntervalMs: 60_000,
      bufferSyncIntervalMs: 60_000,
      onBufferedCountChange: (c) => counts.push(c),
      onFlushSucceeded: () => {
        clearCalls += 1;
      },
      windowTarget: new FakeWindowTarget(),
    });

    expect(await controller.flush()).toBe(false);
    expect(clearCalls).toBe(0);
    expect(counts).toEqual([3]);

    shouldSucceed = true;
    expect(await controller.flush()).toBe(true);
    expect(clearCalls).toBe(1);
    expect(counts).toEqual([3, 0]);
    expect(flushCalls).toBe(2);
  });

  test("beforeunload とクリーンアップ時にタイマー停止・リスナー解除し、未送信時のみベストエフォート送信する", async () => {
    const fakeWin = new FakeWindowTarget();
    let flushCalls = 0;
    let resolveFlush: ((sent: boolean) => void) | null = null;
    const sender = {
      enabled: true,
      bufferedCount: 2,
      flush: () => {
        flushCalls += 1;
        return new Promise<boolean>((resolve) => {
          resolveFlush = resolve;
        });
      },
    };

    const controller = createTelemetryLifecycleController({
      sender,
      flushIntervalMs: 60_000,
      bufferSyncIntervalMs: 60_000,
      onBufferedCountChange: () => {},
      onFlushSucceeded: () => {},
      windowTarget: fakeWin,
    });

    const stop = controller.start();
    expect(fakeWin.listenerCount("beforeunload")).toBe(1);

    // beforeunload と cleanup が連続しても進行中 Promise を共有して二重送信しない
    fakeWin.dispatch("beforeunload");
    stop();
    expect(fakeWin.listenerCount("beforeunload")).toBe(0);
    expect(flushCalls).toBe(1);

    resolveFlush!(true);
    await Promise.resolve();

    // 無効時やバッファ 0 件時は flush を起動しない
    sender.enabled = false;
    sender.bufferedCount = 5;
    const stopDisabled = controller.start();
    fakeWin.dispatch("beforeunload");
    stopDisabled();
    expect(flushCalls).toBe(1);

    sender.enabled = true;
    sender.bufferedCount = 0;
    const stopEmpty = controller.start();
    fakeWin.dispatch("beforeunload");
    stopEmpty();
    expect(flushCalls).toBe(1);
  });

  test("定期フラッシュが成功するとエラークリア通知される", async () => {
    let flushCount = 0;
    let clearCount = 0;
    const sender = {
      enabled: true,
      bufferedCount: 1,
      flush: async () => {
        flushCount += 1;
        sender.bufferedCount = 0;
        return true;
      },
    };

    const controller = createTelemetryLifecycleController({
      sender,
      flushIntervalMs: 25,
      bufferSyncIntervalMs: 60_000,
      onBufferedCountChange: () => {},
      onFlushSucceeded: () => {
        clearCount += 1;
      },
      windowTarget: null,
    });

    const stop = controller.start();
    try {
      await new Promise((resolve) => setTimeout(resolve, 60));
    } finally {
      stop();
    }

    expect(flushCount).toBe(1);
    expect(clearCount).toBe(1);
  });
});

describe("resolveTelemetryFlushFeedback", () => {
  test("送信成功・通信失敗・無効・0 件・サーバー受付停止を正確に区別する", () => {
    expect(
      resolveTelemetryFlushFeedback({
        sent: true,
        enabled: true,
        bufferedCount: 0,
        errorMessage: "",
      }),
    ).toEqual({
      notice: "匿名移動ログを送信しました。",
      error: "",
    });

    expect(
      resolveTelemetryFlushFeedback({
        sent: false,
        enabled: true,
        bufferedCount: 4,
        errorMessage: "移動ログの送信に失敗しました: HTTP 500",
      }),
    ).toEqual({
      notice: "",
      error: "移動ログの送信に失敗しました: HTTP 500",
    });

    expect(
      resolveTelemetryFlushFeedback({
        sent: false,
        enabled: false,
        bufferedCount: 0,
        errorMessage: "",
      }),
    ).toEqual({
      notice: "",
      error: "先に匿名移動ログの送信を有効にしてください。",
    });

    expect(
      resolveTelemetryFlushFeedback({
        sent: false,
        enabled: true,
        bufferedCount: 0,
        errorMessage: "",
      }),
    ).toEqual({
      notice: "送信待ちの移動ログはありません。",
      error: "",
    });

    expect(
      resolveTelemetryFlushFeedback({
        sent: false,
        enabled: true,
        bufferedCount: 3,
        errorMessage: "",
      }),
    ).toEqual({
      notice:
        "現在、サーバー側で移動ログの受け付けを停止しています（データは保持しています）。",
      error: "",
    });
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
      const url = String(input);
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
          JSON.stringify({
            type: "FeatureCollection",
            features: [],
          }),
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
    expect(calls[2]?.url).toContain("v=v20260101");
  });

  test("通常読込時は _cb と cache: no-store を付与せず dataVersion の v クエリのみ付与する", async () => {
    const calls: Array<{ url: string; cache: RequestCache | undefined }> = [];
    await fetchCloudMapBundle({
      catalogUrl,
      fetchFn: makeMockFetch(calls),
    });

    expect(calls.length).toBe(3);
    for (const call of calls) {
      expect(call.url).not.toContain("_cb=");
      expect(call.cache).toBeUndefined();
    }
    expect(calls[2]?.url).toContain("v=v20260101");
  });
});
