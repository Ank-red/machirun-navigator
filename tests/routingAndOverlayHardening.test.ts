/** 経路端点解決・幹線優先・テレメトリ 3D 境界／暗号強制・VR 設定正規化・配信ヘッダ検証テスト */

import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { RoadGraph, RouteEndpointOption } from "@ankred/toolkit-machirun";
import { CloudTelemetrySender } from "@ankred/toolkit-machirun/cloud";
import { buildTelemetryValidBounds } from "../src/core/mapViewport.ts";
import {
  buildPinnedEndpointId,
  CURRENT_POSITION_ENDPOINT_ID,
  findNavigatorRoute,
} from "../src/core/routingAdapter.ts";
import { normalizeVrOverlayConfig } from "../src/core/vrOverlay.ts";

const REPO_ROOT = resolve(import.meta.dir, "..");

describe("経路端点解決・幹線優先・テレメトリ安全境界", () => {
  test("poi:... エンドポイント point 解決と 2D 施設／3D 現在地スナップ分離が機能する", () => {
    const graph: RoadGraph = {
      schemaVersion: 1,
      nodes: [
        { id: "s0", layerId: "Roads", x: 0, y: 10, z: 0 },
        { id: "s1", layerId: "Roads", x: 500, y: 10, z: 0 },
        { id: "t0", layerId: "Roads", x: 0, y: 0, z: 0 },
        { id: "t1", layerId: "Roads", x: 500, y: 0, z: 0 },
      ],
      edges: [
        {
          id: "surface",
          layerId: "Roads",
          from: "s0",
          to: "s1",
          lengthM: 500,
          roadClass: "street",
          allowedModes: ["driving", "walking"],
          speedLimitKmh: 36,
          structure: "surface",
        },
        {
          id: "tunnel",
          layerId: "Roads",
          from: "t0",
          to: "t1",
          lengthM: 500,
          roadClass: "street",
          allowedModes: ["driving", "walking"],
          speedLimitKmh: 36,
          structure: "tunnel",
        },
      ],
    };
    const endpoints: RouteEndpointOption[] = [
      {
        id: "poi:mid-shop",
        label: "沿道商店",
        category: "shop",
        point: { x: 250, y: 0, z: 2 },
        nodeId: "s0",
        is2D: true,
      },
    ];
    const plan = findNavigatorRoute(
      graph,
      CURRENT_POSITION_ENDPOINT_ID,
      "poi:mid-shop",
      {
        mode: "driving",
        currentPosition: { x: 10, y: 10.2, z: 0 },
        routeEndpoints: endpoints,
      },
    );
    expect(plan).not.toBeNull();
    expect(plan?.totalDistanceM ?? 0).toBeGreaterThan(200);
    expect(plan?.totalDistanceM ?? 0).toBeLessThan(260);
  });

  test("3D 境界算出と公開鍵不在時の平文送信拒否（Fail-Closed）が機能する", async () => {
    const bounds = buildTelemetryValidBounds(
      { minLon: 136.0, maxLon: 136.01, minLat: 36.0, maxLat: 36.01 },
      {
        originX: 0,
        originZ: 0,
        originY: 0,
        originLon: 136.0,
        originLat: 36.0,
        metersPerDegreeLon: 90_000,
        metersPerDegreeLat: 110_000,
        rotationDeg: 0,
        invertZ: false,
      },
    );
    expect(bounds.minX).toBeCloseTo(-50, 3);
    expect(bounds.maxX).toBeCloseTo(950, 3);
    expect(bounds.minY).toBe(-60);
    expect(bounds.maxY).toBe(450);

    let posted = 0;
    const errors: unknown[] = [];
    const sender = new CloudTelemetrySender({
      requireEncryption: true,
      fetchPubKeyFn: async () => ({ enabled: true, recipientKey: null }),
      postBatchFn: async () => {
        posted += 1;
      },
      onError: (err) => errors.push(err),
    });
    sender.setEnabled(true);
    sender.setValidBounds(bounds);
    sender.recordSample({
      timestampMs: 1_000,
      x: 10,
      y: 10,
      z: 10,
      source: "osc",
    });
    sender.recordSample({
      timestampMs: 2_000,
      x: 20,
      y: 10,
      z: 10,
      source: "osc",
    });
    const sent = await sender.flush();
    expect(sent).toBe(false);
    expect(posted).toBe(0);
    expect(errors.length).toBeGreaterThan(0);
    expect(sender.bufferedCount).toBe(2);
    sender.dispose();
  });

  test("buildPinnedEndpointId は別レイヤーで同一 feature.id でも衝突しない", () => {
    const idA = buildPinnedEndpointId("layer-shop", "42", 10, 20);
    const idB = buildPinnedEndpointId("layer-public", "42", 10, 20);
    expect(idA).toBe("hit:layer-shop:42");
    expect(idB).toBe("hit:layer-public:42");
    expect(idA).not.toBe(idB);
  });

  test("幹線優先（12.5m/s vs 10m/s）が有効化され、transit 経路不在時は無言で徒歩へ落とさない", () => {
    const graph: RoadGraph = {
      schemaVersion: 1,
      nodes: [
        { id: "a", layerId: "Roads", x: 0, y: 0, z: 0 },
        { id: "b", layerId: "Roads", x: 200, y: 0, z: 0 },
        { id: "c", layerId: "Roads", x: 100, y: 0, z: 12 },
        { id: "d", layerId: "Roads", x: 100, y: 0, z: -12 },
      ],
      edges: [
        {
          id: "street-a-c",
          layerId: "Roads",
          from: "a",
          to: "c",
          lengthM: Math.hypot(100, 12),
          roadClass: "street",
          allowedModes: ["driving", "walking"],
          structure: "surface",
        },
        {
          id: "street-c-b",
          layerId: "Roads",
          from: "c",
          to: "b",
          lengthM: Math.hypot(100, 12),
          roadClass: "street",
          allowedModes: ["driving", "walking"],
          structure: "surface",
        },
        {
          id: "arterial-a-d",
          layerId: "Roads",
          from: "a",
          to: "d",
          lengthM: 106,
          roadClass: "arterial",
          allowedModes: ["driving", "walking"],
          structure: "surface",
        },
        {
          id: "arterial-d-b",
          layerId: "Roads",
          from: "d",
          to: "b",
          lengthM: 106,
          roadClass: "arterial",
          allowedModes: ["driving", "walking"],
          structure: "surface",
        },
      ],
    };

    const endpoints: RouteEndpointOption[] = [
      { id: "poi:a", label: "施設A", point: { x: 0, y: 0, z: 0 }, is2D: true },
      {
        id: "poi:b",
        label: "施設B",
        point: { x: 200, y: 0, z: 0 },
        is2D: true,
      },
    ];

    const drivingPlan = findNavigatorRoute(graph, "poi:a", "poi:b", {
      mode: "driving",
      routeEndpoints: endpoints,
      startYawDeg: 0,
    });
    expect(drivingPlan).not.toBeNull();
    expect(drivingPlan?.edgeIds.some((id) => id.startsWith("arterial"))).toBe(
      true,
    );

    const transitPlan = findNavigatorRoute(graph, "poi:a", "poi:b", {
      mode: "transit",
      routeEndpoints: endpoints,
      transitLayers: [],
    });
    expect(transitPlan).toBeNull();

    const facilityPlan = findNavigatorRoute(graph, "poi:a", "poi:b", {
      mode: "walking",
      routeEndpoints: endpoints,
      currentPosition: null,
    });
    expect(facilityPlan).not.toBeNull();
    expect(
      findNavigatorRoute(graph, CURRENT_POSITION_ENDPOINT_ID, "poi:b", {
        mode: "driving",
        routeEndpoints: endpoints,
        currentPosition: null,
      }),
    ).toBeNull();
  });

  test("normalizeVrOverlayConfig がローカルパス項目を破棄し数値を安全範囲へクランプする", () => {
    const injected = {
      widthM: 99,
      alpha: -2,
      sortOrder: 999_999,
      extraExternalKeys: Array.from({ length: 50 }, (_, i) => `k${i}`),
      openvrDllPath: "C:\\evil.dll",
      fontPath: "C:\\evil.ttf",
      peerDir: "C:\\evil",
      diagnosticsLogPath: "C:\\evil.jsonl",
      watchGesture: {
        enabled: true,
        showNormalAngleDeg: 80,
        hideNormalAngleDeg: 20,
        showGazeAngleDeg: 70,
        hideGazeAngleDeg: 10,
        minDistanceM: 1.5,
        maxDistanceM: 0.2,
      },
    } as unknown as Parameters<typeof normalizeVrOverlayConfig>[0];

    const safe = normalizeVrOverlayConfig(injected);
    expect(safe.widthM).toBe(1.0);
    expect(safe.alpha).toBe(0.1);
    expect(safe.sortOrder).toBe(10_000);
    expect(safe.extraExternalKeys.length).toBe(32);
    expect(safe.watchGesture.hideNormalAngleDeg).toBeGreaterThanOrEqual(
      safe.watchGesture.showNormalAngleDeg,
    );
    expect(safe.watchGesture.maxDistanceM).toBeGreaterThan(
      safe.watchGesture.minDistanceM,
    );
    const asRecord = safe as unknown as Record<string, unknown>;
    expect("openvrDllPath" in asRecord).toBe(false);
    expect("fontPath" in asRecord).toBe(false);
    expect("peerDir" in asRecord).toBe(false);
    expect("diagnosticsLogPath" in asRecord).toBe(false);
  });

  test("Web 配信用の public/_headers セキュリティヘッダが完備されている", () => {
    const headersPath = resolve(REPO_ROOT, "public/_headers");
    expect(existsSync(headersPath)).toBe(true);
    const headers = readFileSync(headersPath, "utf8");
    expect(headers).toContain("X-Content-Type-Options");
    expect(headers).toContain("X-Frame-Options");
    expect(headers).toContain("Referrer-Policy");
    expect(headers).toContain("Permissions-Policy");
    expect(headers).toContain("Cross-Origin-Opener-Policy");
    expect(headers).toContain("Content-Security-Policy:");
    expect(headers).toContain("script-src 'self'");
    expect(headers).toContain("object-src 'none'");
  });
});
