/** mapSources・境界変換・経路探索・Fail-Closed テレメトリの単体テスト */

import { describe, expect, test } from "bun:test";
import { CloudTelemetrySender } from "@ankred/toolkit-machirun/cloud";
import { geoToWorld } from "@ankred/toolkit-machirun/geo";
import { buildRoadGraphFromGeoJson } from "@ankred/toolkit-machirun/routing";
import type {
  MapLayerSource,
  RouteEndpointOption,
} from "@ankred/toolkit-machirun";
import {
  createFallbackCoordinateTransform,
  DEFAULT_GEO_BOUNDS,
  DEFAULT_METERS_PER_DEGREE_LAT,
  DEFAULT_METERS_PER_DEGREE_LON,
  DEFAULT_WORLD_CENTER,
  geoBoundsToWorldBounds,
  worldBoundsToGeoBounds,
} from "../src/core/mapSources.ts";
import { findNavigatorRoute } from "../src/core/routingAdapter.ts";

describe("mapSources & bounds transform", () => {
  test("GeoBounds と WorldBounds2D が実測量係数で往復変換できる", () => {
    const orig = {
      minLon: 135.98,
      maxLon: 136.0,
      minLat: 35.995,
      maxLat: 36.005,
    };
    const transform = createFallbackCoordinateTransform(orig);
    expect(transform.metersPerDegreeLon).toBe(DEFAULT_METERS_PER_DEGREE_LON);
    expect(transform.metersPerDegreeLat).toBe(DEFAULT_METERS_PER_DEGREE_LAT);
    const world = geoBoundsToWorldBounds(orig, transform);
    const back = worldBoundsToGeoBounds(world, transform);
    expect(back.minLon).toBeCloseTo(orig.minLon, 6);
    expect(back.maxLon).toBeCloseTo(orig.maxLon, 6);
    expect(back.minLat).toBeCloseTo(orig.minLat, 6);
    expect(back.maxLat).toBeCloseTo(orig.maxLat, 6);
  });

  test("DEFAULT_GEO_BOUNDS は町林市の実ワールド測量範囲 3000m×3000m および中心座標と整合する", () => {
    expect(DEFAULT_GEO_BOUNDS).toEqual({
      minLon: 135.97172718,
      minLat: 35.97800898,
      maxLon: 136.00500237,
      maxLat: 36.00504934,
    });
    const transform = {
      originX: 0,
      originZ: 0,
      originLon: 136.0,
      originLat: 36.0,
      metersPerDegreeLon: DEFAULT_METERS_PER_DEGREE_LON,
      metersPerDegreeLat: DEFAULT_METERS_PER_DEGREE_LAT,
    };
    const world = geoBoundsToWorldBounds(DEFAULT_GEO_BOUNDS, transform);
    expect(world.maxX - world.minX).toBeCloseTo(3000, 1);
    expect(world.maxZ - world.minZ).toBeCloseTo(3000, 1);
    expect((world.minX + world.maxX) * 0.5).toBeCloseTo(
      DEFAULT_WORLD_CENTER.x,
      1,
    );
    expect((world.minZ + world.maxZ) * 0.5).toBeCloseTo(
      DEFAULT_WORLD_CENTER.z,
      1,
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
    const roadLayer: MapLayerSource = {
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
    };

    const graph = buildRoadGraphFromGeoJson(
      [{ layerId: roadLayer.entry.id, collection: roadLayer.collection }],
      { coordinateTransform: transform, snapToleranceM: 2.5 },
    );
    expect(graph.edges.length).toBeGreaterThan(0);

    const endpoints: RouteEndpointOption[] = [
      {
        id: "start",
        label: "市役所前",
        point: geoToWorld({ lon: 136.0, lat: 36.0 }, transform),
        is2D: true,
      },
      {
        id: "goal",
        label: "町林駅",
        point: geoToWorld({ lon: 136.005, lat: 36.005 }, transform),
        is2D: true,
      },
    ];
    const plan = findNavigatorRoute(graph, "start", "goal", {
      routeEndpoints: endpoints,
    });
    expect(plan).not.toBeNull();
    expect(plan!.totalDistanceM).toBeGreaterThan(100);
    expect(plan!.steps.length).toBeGreaterThanOrEqual(2);
  });
});

describe("CloudTelemetrySender Fail-Closed", () => {
  test("既定無効（enabled=false）では記録しない", () => {
    const sender = new CloudTelemetrySender({
      endpointUrl: "https://example.org/v1/telemetry",
      publicKeyUrl: "https://example.org/v1/telemetry/public-key",
    });
    expect(sender.enabled).toBe(false);
    expect(
      sender.recordSample({
        timestampMs: 1_700_000_000_000,
        x: 10,
        y: 0,
        z: 20,
        source: "osc",
      }),
    ).toBe(false);
    expect(sender.bufferedCount).toBe(0);
    sender.dispose();
  });
});
