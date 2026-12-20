/** mapSources・境界変換・経路探索・Fail-Closed テレメトリの単体テスト */

import { describe, expect, test } from "bun:test";
import type { MapLayerSource } from "@ankred/toolkit-machirun";
import {
  adaptLegacyManifestInput,
  buildInitialMapSources,
  createFallbackCoordinateTransform,
  geoBoundsToWorldBounds,
  validateManifestUrl,
  worldBoundsToGeoBounds,
} from "../src/core/mapSources.ts";
import {
  buildNavigatorRoadGraph,
  extractRouteEndpointCatalog,
  findNavigatorRoute,
} from "../src/core/routingAdapter.ts";
import {
  createFailClosedTelemetryCollector,
  parseTelemetryPublicKeyJson,
} from "../src/core/telemetryService.ts";

describe("mapSources & bounds transform", () => {
  test("マニフェスト URL は https と同一オリジン相対パスのみ許可する", () => {
    expect(validateManifestUrl("/local-map/manifest.json")).toBe(
      "/local-map/manifest.json",
    );
    expect(
      validateManifestUrl("https://cdn.example.org/map/manifest.json"),
    ).toBe("https://cdn.example.org/map/manifest.json");
    expect(validateManifestUrl("http://evil.example/manifest.json")).toBeNull();
    expect(validateManifestUrl("javascript:alert(1)")).toBeNull();
    expect(validateManifestUrl("//evil.example/manifest.json")).toBeNull();
    expect(validateManifestUrl("data:image/png;base64,AAAA")).toBeNull();
  });

  test("GeoBounds と WorldBounds2D が往復変換できる", () => {
    const orig = {
      minLon: 135.98,
      maxLon: 136.0,
      minLat: 35.995,
      maxLat: 36.005,
    };
    const transform = createFallbackCoordinateTransform(orig);
    const world = geoBoundsToWorldBounds(orig, transform);
    const back = worldBoundsToGeoBounds(world, transform);
    expect(back.minLon).toBeCloseTo(orig.minLon, 6);
    expect(back.maxLon).toBeCloseTo(orig.maxLon, 6);
    expect(back.minLat).toBeCloseTo(orig.minLat, 6);
    expect(back.maxLat).toBeCloseTo(orig.maxLat, 6);
  });

  test("非 Tauri 環境のソース一覧にはローカルフォルダ項目を含めない", () => {
    const webSources = buildInitialMapSources(
      "https://example.org/manifest.json",
      false,
    );
    expect(webSources.some((s) => s.kind === "tauri-folder")).toBe(false);
    expect(webSources.some((s) => s.kind === "remote")).toBe(true);

    const tauriSources = buildInitialMapSources(undefined, true);
    expect(tauriSources.some((s) => s.kind === "tauri-folder")).toBe(true);
  });

  test("旧 fileName 形式の manifest を v1 互換形式へ変換できる", () => {
    const adapted = adaptLegacyManifestInput(
      {
        generatedAt: "2026-01-01T00:00:00Z",
        layers: [{ fileName: "BusRouteKamogai_1.json" }],
      },
      "/local-map/layers/",
    ) as { schemaVersion: number; layers: Array<{ id: string; file: string }> };
    expect(adapted.schemaVersion).toBe(1);
    expect(adapted.layers[0]?.id).toBe("BusRouteKamogai_1.json");
    expect(adapted.layers[0]?.file).toBe(
      "/local-map/layers/BusRouteKamogai_1.json",
    );
  });
});

describe("routingAdapter", () => {
  test("道路レイヤーからグラフを構築して2地点間の経路を探索できる", () => {
    const transform = createFallbackCoordinateTransform({
      minLon: 136.0,
      maxLon: 136.01,
      minLat: 36.0,
      maxLat: 36.01,
    });
    const layers: MapLayerSource[] = [
      {
        entry: {
          id: "road-1",
          name: "幹線道路",
          category: "road",
          url: "/road.geojson",
        },
        visible: true,
        collection: {
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              geometry: {
                type: "LineString",
                coordinates: [
                  [136.0, 36.0],
                  [136.005, 36.0],
                  [136.005, 36.005],
                ],
              },
              properties: { name: "中央通り" },
            },
          ],
        },
      },
      {
        entry: {
          id: "stop-1",
          name: "停留所",
          category: "bus-stop",
          url: "/stop.geojson",
        },
        visible: true,
        collection: {
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              id: "start",
              geometry: { type: "Point", coordinates: [136.0, 36.0] },
              properties: { name: "市役所前" },
            },
            {
              type: "Feature",
              id: "goal",
              geometry: { type: "Point", coordinates: [136.005, 36.005] },
              properties: { name: "町林駅" },
            },
          ],
        },
      },
    ];

    const graph = buildNavigatorRoadGraph(layers, transform);
    expect(graph.edges.length).toBeGreaterThan(0);
    const catalog = extractRouteEndpointCatalog(layers, transform);
    const plan = findNavigatorRoute(graph, catalog, "start", "goal");
    expect(plan).not.toBeNull();
    expect(plan!.totalDistanceM).toBeGreaterThan(100);
    expect(plan!.steps.length).toBeGreaterThanOrEqual(2);
  });
});

describe("telemetryService", () => {
  test("TelemetryCollector は既定 Fail-Closed（optedIn=false）で記録しない", () => {
    const collector = createFailClosedTelemetryCollector();
    expect(collector.optedIn).toBe(false);
    expect(
      collector.recordSample({
        timestampMs: 1_700_000_000_000,
        x: 10,
        y: 0,
        z: 20,
        source: "osc",
      }),
    ).toBe(false);
    expect(collector.bufferedCount).toBe(0);
  });

  test("公開鍵設定 JSON の形式を検証する", () => {
    expect(
      parseTelemetryPublicKeyJson(
        '{"keyId":"v1","publicKeyBase64Url":"BAECAwQ"}',
      ),
    ).toEqual({ keyId: "v1", publicKeyBase64Url: "BAECAwQ" });
    expect(parseTelemetryPublicKeyJson("{broken")).toBeNull();
    expect(parseTelemetryPublicKeyJson('{"keyId":""}')).toBeNull();
  });
});
