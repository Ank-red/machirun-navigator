/** OSC ポート検証・停止時リセットおよび VR ミニマップ向き連動・キャプション一本化の回帰テスト */

import { describe, expect, test } from "bun:test";
import type { PositionSnapshot } from "@ankred/toolkit-machirun";
import { PositionTracker } from "@ankred/toolkit-machirun/position";
import {
  buildVrMiniMapRenderKey,
  resolveVrMiniMapSize,
} from "@ankred/toolkit-machirun/vr-minimap";
import type { VrMiniMapRenderKeyInput } from "@ankred/toolkit-machirun/vr-minimap";
import {
  DEFAULT_OSC_HOST,
  DEFAULT_OSC_PORT,
  parseStoredOscConfig,
  resetOscTrackingState,
  resolveOscRelayRoleDisplay,
  shouldSyncOscConfigFromStatus,
  validateOscHost,
  validateOscPort,
} from "../src/core/oscBridge.ts";
import { buildNavigatorVrPanelState } from "../src/core/vrOverlay.ts";

describe("validateOscHost", () => {
  test("ループバックアドレス（127.0.0.1 / localhost / ::1 / [::1]）のみを許可し正規化して返す", () => {
    expect(validateOscHost("127.0.0.1")).toEqual({
      ok: true,
      host: "127.0.0.1",
    });
    expect(validateOscHost(" localhost ")).toEqual({
      ok: true,
      host: "127.0.0.1",
    });
    expect(validateOscHost("::1")).toEqual({ ok: true, host: "::1" });
    expect(validateOscHost("[::1]")).toEqual({ ok: true, host: "::1" });

    for (const bad of [
      "",
      "   ",
      "0.0.0.0",
      "192.168.1.10",
      "example.com",
      null,
    ]) {
      expect(validateOscHost(bad).ok).toBe(false);
    }
  });
});

describe("validateOscPort", () => {
  test("1〜65535 の整数および数字文字列を許可し数値化して返す", () => {
    expect(validateOscPort(1)).toEqual({ ok: true, port: 1 });
    expect(validateOscPort(9001)).toEqual({ ok: true, port: 9001 });
    expect(validateOscPort("9001")).toEqual({ ok: true, port: 9001 });
    expect(validateOscPort(" 65535 ")).toEqual({ ok: true, port: 65535 });
  });

  test("範囲外・小数・空文字・非数値入力を拒否する", () => {
    const invalidInputs: unknown[] = [
      0,
      -1,
      65536,
      9001.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      "",
      "   ",
      "abc",
      "9001.2",
      null,
      undefined,
      {},
    ];
    for (const raw of invalidInputs) {
      const result = validateOscPort(raw);
      expect(result.ok).toBe(false);
    }
  });
});

describe("OSC config persistence & status sync", () => {
  test("保存済み JSON からモード・ホスト・ポート・autoStart を安全に復元する", () => {
    expect(
      parseStoredOscConfig(
        JSON.stringify({ host: "localhost", port: 9123, autoStart: true }),
      ),
    ).toEqual({
      mode: "auto",
      host: "127.0.0.1",
      port: 9123,
      autoStart: true,
    });

    expect(
      parseStoredOscConfig(
        JSON.stringify({
          mode: "manual",
          host: "127.0.0.1",
          port: 9001,
          autoStart: false,
        }),
      ),
    ).toEqual({
      mode: "manual",
      host: "127.0.0.1",
      port: 9001,
      autoStart: false,
    });

    expect(
      parseStoredOscConfig(
        JSON.stringify({
          mode: "invalid",
          host: "0.0.0.0",
          port: 99999,
          autoStart: "yes",
        }),
      ),
    ).toEqual({
      mode: "auto",
      host: DEFAULT_OSC_HOST,
      port: DEFAULT_OSC_PORT,
      autoStart: false,
    });

    expect(parseStoredOscConfig("{broken")).toEqual({
      mode: "auto",
      host: DEFAULT_OSC_HOST,
      port: DEFAULT_OSC_PORT,
      autoStart: false,
    });
  });

  test("非聴取時の停止中ステータスでは保存済み設定を上書きしない", () => {
    expect(shouldSyncOscConfigFromStatus(null)).toBe(false);
    expect(shouldSyncOscConfigFromStatus({ isListening: false })).toBe(false);
    expect(shouldSyncOscConfigFromStatus({ isListening: true })).toBe(true);
  });

  test("リレーロール表示定義が oscquery / leader / follower / conflict / stopped を返す", () => {
    expect(resolveOscRelayRoleDisplay("oscquery").chipClass).toBe("primary");
    expect(resolveOscRelayRoleDisplay("leader").chipClass).toBe("primary");
    expect(resolveOscRelayRoleDisplay("follower").chipClass).toBe("secondary");
    expect(resolveOscRelayRoleDisplay("conflict").chipClass).toBe("error");
    expect(resolveOscRelayRoleDisplay("stopped").chipClass).toBe("border");
  });
});

describe("resetOscTrackingState", () => {
  test("停止時に PositionTracker の履歴・現在地スナップショットを破棄し UI クリアを実行する", () => {
    const tracker = new PositionTracker();
    const observed: Array<PositionSnapshot | null> = [];
    const unsub = tracker.subscribe((snap) => observed.push(snap), false);

    tracker.pushSample({
      timestampMs: 1000,
      x: 10,
      y: 0,
      z: 20,
      yawDeg: 45,
      source: "osc",
    });
    expect(tracker.getSnapshot()).not.toBeNull();

    let latestUiPosition: PositionSnapshot | null = tracker.getSnapshot();
    let clearCalled = 0;

    resetOscTrackingState(tracker, () => {
      clearCalled += 1;
      latestUiPosition = null;
    });

    expect(tracker.getSnapshot()).toBeNull();
    expect(latestUiPosition).toBeNull();
    expect(clearCalled).toBe(1);
    expect(observed.at(-1)).toBeNull();
    unsub();
  });
});

describe("VR mini-map & caption regressions", () => {
  const baseKeyInput: VrMiniMapRenderKeyInput = {
    placement: "wrist",
    orientationMode: "north-up",
    size: { widthPx: 464, heightPx: 471 },
    layers: [],
    transform: {
      originX: 0,
      originZ: 0,
      originLon: 136.0,
      originLat: 36.0,
      metersPerDegreeLon: 90_000,
      metersPerDegreeLat: 111_000,
    },
    routePlan: null,
    routeProgress: null,
    currentPosition: null,
    mapCenter: { lon: 136.0, lat: 36.0 },
  };

  test("手首ミニマップ高さを共存ピア数（2 件以上でタブ欄確保）に応じて切り替える", () => {
    expect(resolveVrMiniMapSize("wrist", 0)).toEqual({
      widthPx: 464,
      heightPx: 471,
    });
    expect(resolveVrMiniMapSize("wrist", 1)).toEqual({
      widthPx: 464,
      heightPx: 471,
    });
    expect(resolveVrMiniMapSize("wrist", 2)).toEqual({
      widthPx: 464,
      heightPx: 417,
    });
    expect(resolveVrMiniMapSize("wrist", 3)).toEqual({
      widthPx: 464,
      heightPx: 417,
    });
    expect(resolveVrMiniMapSize("headLocked", 3)).toEqual({
      widthPx: 472,
      heightPx: 340,
    });
  });

  test("buildVrMiniMapRenderKey に orientationMode が含まれ、切替時にキーが変化する", () => {
    const northKey = buildVrMiniMapRenderKey({
      ...baseKeyInput,
      orientationMode: "north-up",
    });
    const headingKey = buildVrMiniMapRenderKey({
      ...baseKeyInput,
      orientationMode: "heading-up",
    });
    expect(northKey).not.toBe(headingKey);
    expect(northKey).toContain("north-up");
    expect(headingKey).toContain("heading-up");
  });

  test("ルート逸脱時は上部 mapCaption を重複設定せず isOffRoute のみ true にする", () => {
    const offRoutePanel = buildNavigatorVrPanelState({
      routePlan: {
        points: [],
        nodeIds: [],
        edgeIds: [],
        totalDistanceM: 500,
        estimatedDurationSec: 60,
        steps: [
          {
            index: 0,
            maneuver: "straight",
            distanceM: 500,
            instruction: "直進",
            point: { x: 0, y: 0, z: 0 },
            turnAngleDeg: 0,
          },
        ],
      },
      routeProgress: {
        snappedPoint: { x: 0, y: 0, z: 0 },
        edgeId: "e1",
        distanceAlongRouteM: 100,
        remainingDistanceM: 400,
        nextStepIndex: 0,
        distanceToNextStepM: 400,
        deviationM: 40,
        isOffRoute: true,
        isArrived: false,
      },
      destinationLabel: "町林駅",
      travelMode: "driving",
      orientationMode: "heading-up",
      currentPosition: null,
      oscListening: true,
      canReroute: true,
    });

    expect(offRoutePanel.isOffRoute).toBe(true);
    expect(offRoutePanel.mapCaption).toBeNull();

    const explicitCaptionPanel = buildNavigatorVrPanelState({
      routePlan: null,
      routeProgress: null,
      destinationLabel: "",
      travelMode: "driving",
      orientationMode: "north-up",
      currentPosition: null,
      oscListening: true,
      canReroute: false,
      mapCaption: "北が上",
    });
    expect(explicitCaptionPanel.mapCaption).toBe("北が上");
  });
});
