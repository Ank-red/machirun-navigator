/** VR ミニマップ静止ヒステリシス・速度バケット・可視ゲート・プレビュー制御・25m 検索座標量子化の単体テスト */

import { describe, expect, test } from "bun:test";
import type {
  MapLayerSource,
  PositionSnapshot,
  RoutePlan,
  RouteProgress,
  WorldCoordinateTransform,
} from "@ankred/toolkit-machirun";
import {
  resolveQuantizedSearchReference,
  SEARCH_REFERENCE_GRID_M,
} from "../src/core/mapSearch.ts";
import {
  bucketMiniMapSpeedMps,
  buildVrMiniMapRenderKey,
  computeAngularDiffDeg,
  createVrMiniMapRenderSnapshot,
  packMiniMapRawFrame,
  shouldExecuteVrPreviewRefresh,
  shouldRenderVrMiniMapForState,
  shouldRerenderVrMiniMap,
  VR_MINIMAP_RAW_HEADER_BYTES,
} from "@ankred/toolkit-machirun/vr-minimap";
import type { VrMiniMapRenderKeyInput } from "@ankred/toolkit-machirun/vr-minimap";

const TRANSFORM: WorldCoordinateTransform = {
  originX: 0,
  originZ: 0,
  originLon: 136.0,
  originLat: 36.0,
  metersPerDegreeLon: 90_000,
  metersPerDegreeLat: 111_000,
};

const BASE_LAYER: MapLayerSource = {
  entry: {
    id: "Roads_Machibayashi.json",
    name: "道路",
    category: "road",
    url: "/roads.geojson",
  },
  visible: true,
  collection: { type: "FeatureCollection", features: [] },
};

function makePos(overrides: Partial<PositionSnapshot> = {}): PositionSnapshot {
  return {
    timestampMs: 1000,
    x: 100,
    y: 0,
    z: 200,
    yawDeg: 90,
    speedMps: 1.0,
    source: "osc",
    sampleCount: 1,
    headingCalibrated: false,
    ...overrides,
  };
}

function makeKeyInput(
  overrides: Partial<VrMiniMapRenderKeyInput> = {},
): VrMiniMapRenderKeyInput {
  return {
    placement: "wrist",
    orientationMode: "heading-up",
    size: { widthPx: 464, heightPx: 471 },
    layers: [BASE_LAYER],
    transform: TRANSFORM,
    routePlan: null,
    routeProgress: null,
    currentPosition: makePos(),
    mapCenter: { lon: 136.0, lat: 36.0 },
    ...overrides,
  };
}

describe("VR minimap speed bucketing & hysteresis", () => {
  test("速度バケットが 0 / 6 / 13 / 22 m/s に離散化され微細変動がキーへ混入しない", () => {
    expect(bucketMiniMapSpeedMps(undefined)).toBe(0);
    expect(bucketMiniMapSpeedMps(0)).toBe(0);
    expect(bucketMiniMapSpeedMps(5.9)).toBe(0);
    expect(bucketMiniMapSpeedMps(6.0)).toBe(6);
    expect(bucketMiniMapSpeedMps(12.9)).toBe(6);
    expect(bucketMiniMapSpeedMps(13.0)).toBe(13);
    expect(bucketMiniMapSpeedMps(21.9)).toBe(13);
    expect(bucketMiniMapSpeedMps(22.0)).toBe(22);
    expect(bucketMiniMapSpeedMps(45.0)).toBe(22);

    const k1 = buildVrMiniMapRenderKey(
      makeKeyInput({ currentPosition: makePos({ speedMps: 1.2 }) }),
    );
    const k2 = buildVrMiniMapRenderKey(
      makeKeyInput({ currentPosition: makePos({ speedMps: 5.4 }) }),
    );
    const k3 = buildVrMiniMapRenderKey(
      makeKeyInput({ currentPosition: makePos({ speedMps: 8.0 }) }),
    );
    expect(k1).toBe(k2);
    expect(k1).not.toBe(k3);
  });

  test("水平移動 1.5m 未満・方位変化 4.0° 未満では再描画をスキップする", () => {
    expect(computeAngularDiffDeg(359, 1)).toBeCloseTo(2);
    expect(computeAngularDiffDeg(10, 350)).toBeCloseTo(20);

    const base = createVrMiniMapRenderSnapshot(makeKeyInput());
    expect(shouldRerenderVrMiniMap(null, base)).toBe(true);
    expect(shouldRerenderVrMiniMap(base, base)).toBe(false);

    // 1.4m 移動 + 3.5° 変化 + 同一速度バケット -> スキップ
    const jitter = createVrMiniMapRenderSnapshot(
      makeKeyInput({
        currentPosition: makePos({
          x: 101.0,
          z: 200.9,
          yawDeg: 93.5,
          speedMps: 4.8,
        }),
      }),
    );
    expect(shouldRerenderVrMiniMap(base, jitter)).toBe(false);

    // 1.5m 以上の移動 -> 再描画
    const moved = createVrMiniMapRenderSnapshot(
      makeKeyInput({
        currentPosition: makePos({ x: 101.5, z: 200 }),
      }),
    );
    expect(shouldRerenderVrMiniMap(base, moved)).toBe(true);

    // 4.0° 以上の回転 -> 再描画（0° 跨ぎ境界含む）
    const nearZero = createVrMiniMapRenderSnapshot(
      makeKeyInput({ currentPosition: makePos({ yawDeg: 358 }) }),
    );
    const rotatedSmall = createVrMiniMapRenderSnapshot(
      makeKeyInput({ currentPosition: makePos({ yawDeg: 1.5 }) }),
    );
    const rotatedLarge = createVrMiniMapRenderSnapshot(
      makeKeyInput({ currentPosition: makePos({ yawDeg: 2.0 }) }),
    );
    expect(shouldRerenderVrMiniMap(nearZero, rotatedSmall)).toBe(false);
    expect(shouldRerenderVrMiniMap(nearZero, rotatedLarge)).toBe(true);

    // north-up 時は方位揺れで再描画しない
    const northBase = createVrMiniMapRenderSnapshot(
      makeKeyInput({ orientationMode: "north-up" }),
    );
    const northTurned = createVrMiniMapRenderSnapshot(
      makeKeyInput({
        orientationMode: "north-up",
        currentPosition: makePos({ yawDeg: 240 }),
      }),
    );
    expect(shouldRerenderVrMiniMap(northBase, northTurned)).toBe(false);
  });

  test("案内ステップ変更またはルート・配置・速度バケット変更時は即座に再描画する", () => {
    const plan: RoutePlan = {
      points: [],
      nodeIds: ["n1", "n2"],
      edgeIds: ["e1"],
      totalDistanceM: 400,
      estimatedDurationSec: 60,
      steps: [],
    };
    const progress0: RouteProgress = {
      snappedPoint: { x: 0, y: 0, z: 0 },
      edgeId: "e1",
      distanceAlongRouteM: 10,
      remainingDistanceM: 390,
      nextStepIndex: 0,
      distanceToNextStepM: 100,
      deviationM: 0,
      isOffRoute: false,
      isArrived: false,
    };
    const progress0Minor: RouteProgress = {
      ...progress0,
      distanceAlongRouteM: 11,
      remainingDistanceM: 389,
    };
    const progress1: RouteProgress = {
      ...progress0,
      nextStepIndex: 1,
    };

    const s0 = createVrMiniMapRenderSnapshot(
      makeKeyInput({ routePlan: plan, routeProgress: progress0 }),
    );
    const s0Minor = createVrMiniMapRenderSnapshot(
      makeKeyInput({ routePlan: plan, routeProgress: progress0Minor }),
    );
    const s1 = createVrMiniMapRenderSnapshot(
      makeKeyInput({ routePlan: plan, routeProgress: progress1 }),
    );
    const sSpeed = createVrMiniMapRenderSnapshot(
      makeKeyInput({
        routePlan: plan,
        routeProgress: progress0,
        currentPosition: makePos({ speedMps: 10 }),
      }),
    );
    expect(shouldRerenderVrMiniMap(s0, s0Minor)).toBe(false);
    expect(shouldRerenderVrMiniMap(s0, s1)).toBe(true);
    expect(shouldRerenderVrMiniMap(s0, sSpeed)).toBe(true);
  });
});

describe("VR visibility gate & preview throttle", () => {
  test("プレビュー非表示時は停止中・未接続・手首非表示で描画をスキップし、非アクティブピアでも表示中またはヘッドロック時は継続する", () => {
    const activeStatus = {
      running: true,
      steamvrConnected: true,
      visible: true,
      isActivePeer: true,
    };
    expect(
      shouldRenderVrMiniMapForState({
        previewVisible: false,
        status: activeStatus,
        placement: "wrist",
      }),
    ).toBe(true);
    expect(
      shouldRenderVrMiniMapForState({
        previewVisible: false,
        status: { ...activeStatus, running: false },
        placement: "wrist",
      }),
    ).toBe(false);
    expect(
      shouldRenderVrMiniMapForState({
        previewVisible: false,
        status: { ...activeStatus, steamvrConnected: false },
        placement: "headLocked",
      }),
    ).toBe(false);
    expect(
      shouldRenderVrMiniMapForState({
        previewVisible: false,
        status: { ...activeStatus, visible: false },
        placement: "wrist",
      }),
    ).toBe(false);
    expect(
      shouldRenderVrMiniMapForState({
        previewVisible: false,
        status: { ...activeStatus, visible: false },
        placement: "headLocked",
      }),
    ).toBe(true);
    expect(
      shouldRenderVrMiniMapForState({
        previewVisible: false,
        status: { ...activeStatus, isActivePeer: false, visible: true },
        placement: "wrist",
      }),
    ).toBe(true);
    expect(
      shouldRenderVrMiniMapForState({
        previewVisible: false,
        status: { ...activeStatus, isActivePeer: false, visible: false },
        placement: "wrist",
      }),
    ).toBe(false);
    expect(
      shouldRenderVrMiniMapForState({
        previewVisible: false,
        status: { ...activeStatus, isActivePeer: false, visible: false },
        placement: "headLocked",
      }),
    ).toBe(true);
    expect(
      shouldRenderVrMiniMapForState({
        previewVisible: true,
        status: { ...activeStatus, running: false, steamvrConnected: false },
        placement: "wrist",
      }),
    ).toBe(true);
  });

  test("プレビュー更新は非表示時に常にスキップし、表示時は 1000ms スロットル（force のみ即時）", () => {
    expect(
      shouldExecuteVrPreviewRefresh({
        previewVisible: false,
        isRenderingPreview: false,
        force: true,
        elapsedMs: 10_000,
      }),
    ).toBe(false);
    expect(
      shouldExecuteVrPreviewRefresh({
        previewVisible: true,
        isRenderingPreview: false,
        force: false,
        elapsedMs: 999,
      }),
    ).toBe(false);
    expect(
      shouldExecuteVrPreviewRefresh({
        previewVisible: true,
        isRenderingPreview: false,
        force: false,
        elapsedMs: 1000,
      }),
    ).toBe(true);
    expect(
      shouldExecuteVrPreviewRefresh({
        previewVisible: true,
        isRenderingPreview: false,
        force: true,
        elapsedMs: 50,
      }),
    ).toBe(true);
    expect(
      shouldExecuteVrPreviewRefresh({
        previewVisible: true,
        isRenderingPreview: true,
        force: true,
        elapsedMs: 5000,
      }),
    ).toBe(false);
  });
});

describe("packMiniMapRawFrame", () => {
  test("先頭 8 バイト LE ヘッダ + RGBA8888 を構築し、不正寸法・長さ不一致を拒否する", () => {
    const rgba = new Uint8Array([1, 2, 3, 255, 4, 5, 6, 255]);
    const packed = packMiniMapRawFrame({ width: 2, height: 1, rgba });
    expect(packed.byteLength).toBe(VR_MINIMAP_RAW_HEADER_BYTES + 8);
    const view = new DataView(packed.buffer);
    expect(view.getUint32(0, true)).toBe(2);
    expect(view.getUint32(4, true)).toBe(1);
    expect(Array.from(packed.slice(8))).toEqual([1, 2, 3, 255, 4, 5, 6, 255]);

    expect(() => packMiniMapRawFrame({ width: 0, height: 1, rgba })).toThrow();
    expect(() =>
      packMiniMapRawFrame({
        width: 1025,
        height: 1,
        rgba: new Uint8Array(4100),
      }),
    ).toThrow();
    expect(() => packMiniMapRawFrame({ width: 2, height: 2, rgba })).toThrow();
  });
});

describe("resolveQuantizedSearchReference", () => {
  test("25m グリッド内の微小移動では同一キーを返し、境界越え時のみ更新する", () => {
    expect(SEARCH_REFERENCE_GRID_M).toBe(25);
    const p1 = resolveQuantizedSearchReference(
      makePos({ x: 102, z: 204 }),
      { lon: 136.0, lat: 36.0 },
      TRANSFORM,
    );
    const p2 = resolveQuantizedSearchReference(
      makePos({ x: 110, z: 208 }),
      { lon: 136.0, lat: 36.0 },
      TRANSFORM,
    );
    const p3 = resolveQuantizedSearchReference(
      makePos({ x: 120, z: 200 }),
      { lon: 136.0, lat: 36.0 },
      TRANSFORM,
    );
    expect(p1.key).toBe(p2.key);
    expect(p1.point).toEqual(p2.point);
    expect(p1.key).not.toBe(p3.key);

    // 現在地なし（mapCenter 基準）も 25m グリッドで量子化される
    const c1 = resolveQuantizedSearchReference(
      null,
      { lon: 136.0, lat: 36.0 },
      TRANSFORM,
    );
    const c2 = resolveQuantizedSearchReference(
      null,
      { lon: 136.0 + 5 / 90_000, lat: 36.0 + 5 / 111_000 },
      TRANSFORM,
    );
    const c3 = resolveQuantizedSearchReference(
      null,
      { lon: 136.0 + 30 / 90_000, lat: 36.0 },
      TRANSFORM,
    );
    expect(c1.key).toBe(c2.key);
    expect(c1.key).not.toBe(c3.key);
  });
});
