/** 第 24 次作戦回帰テスト: 経路端点解決・スナップ分離・テレメトリ 3D 境界・暗号強制 */
import { describe, expect, test } from "bun:test";
import { CloudTelemetrySender } from "@ankred/toolkit-machirun/cloud";
import type { RoadGraph, RouteEndpointOption } from "@ankred/toolkit-machirun";
import {
  CURRENT_POSITION_ENDPOINT_ID,
  findNavigatorRoute,
} from "../src/core/routingAdapter.ts";
import { buildTelemetryValidBounds } from "../src/states/navigatorRouting.ts";

describe("op24 Navigator hardening", () => {
  test("[B-1][B-2] poi:... エンドポイント point 解決と 2D 施設／3D 現在地スナップ分離が機能する", () => {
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
      { options: [], coordinates: new Map() },
      CURRENT_POSITION_ENDPOINT_ID,
      "poi:mid-shop",
      {
        mode: "driving",
        currentPosition: { x: 10, y: 10.2, z: 0 },
        routeEndpoints: endpoints,
      },
    );
    expect(plan).not.toBeNull();
    expect(plan!.totalDistanceM).toBeGreaterThan(200);
    expect(plan!.totalDistanceM).toBeLessThan(260);
  });

  test("[A-4][A-5] 3D 境界算出と公開鍵不在時の平文送信拒否（Fail-Closed）", async () => {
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
});
