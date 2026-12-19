/** geoProjection の投影・逆変換・bbox・フィット・ヒットテスト単体テスト */

import { describe, expect, test } from "bun:test";
import {
  computeLayersBounds,
  fitBoundsToCamera,
  hitTestFeatures,
  projectToScreen,
  unprojectFromScreen,
} from "../src/core/geoProjection.ts";
import type { MapLayer } from "../src/core/types.ts";

describe("geoProjection", () => {
  const sampleLayers: MapLayer[] = [
    {
      id: "bus-stop-1",
      fileName: "BusStopKamogai_0.json",
      label: "バス停：鴨飼線",
      category: "bus-stop",
      color: "#ef6c00",
      visible: true,
      source: "manifest",
      features: [
        {
          id: "p1",
          label: "市役所前",
          geometry: { type: "Point", coordinates: [136.0, 36.0] },
          properties: { BusStopName: "市役所前" },
        },
        {
          id: "p2",
          label: "町林駅",
          geometry: { type: "Point", coordinates: [136.01, 36.005] },
          properties: { BusStopName: "町林駅" },
        },
      ],
    },
    {
      id: "bus-route-1",
      fileName: "BusRouteKamogai_1.json",
      label: "鴨飼線",
      category: "bus-route",
      color: "#1e88e5",
      visible: true,
      source: "manifest",
      features: [
        {
          id: "l1",
          label: "鴨飼線",
          geometry: {
            type: "LineString",
            coordinates: [
              [136.0, 36.0],
              [136.01, 36.0],
            ],
          },
          properties: { RouteName: "鴨飼線" },
        },
      ],
    },
  ];

  test("computeLayersBounds が全地物の経緯度範囲を算出する", () => {
    const bounds = computeLayersBounds(sampleLayers);
    expect(bounds.minLon).toBeCloseTo(136.0, 6);
    expect(bounds.maxLon).toBeCloseTo(136.01, 6);
    expect(bounds.minLat).toBeCloseTo(36.0, 6);
    expect(bounds.maxLat).toBeCloseTo(36.005, 6);
  });

  test("projectToScreen と unprojectFromScreen が往復一致する", () => {
    const bounds = computeLayersBounds(sampleLayers);
    const camera = fitBoundsToCamera(bounds, 800, 600, 40);
    const orig = [136.004, 36.0025] as const;
    const screen = projectToScreen(orig, camera, 800, 600);
    const back = unprojectFromScreen(screen, camera, 800, 600);
    expect(back[0]).toBeCloseTo(orig[0], 7);
    expect(back[1]).toBeCloseTo(orig[1], 7);
  });

  test("hitTestFeatures が Point を LineString より優先して検出する", () => {
    const bounds = computeLayersBounds(sampleLayers);
    const camera = fitBoundsToCamera(bounds, 800, 600, 40);
    const pt = projectToScreen([136.0, 36.0], camera, 800, 600);
    const hit = hitTestFeatures(pt, sampleLayers, camera, 800, 600, 12);
    expect(hit?.feature.id).toBe("p1");
  });

  test("hitTestFeatures が LineString 上のクリックを検出する", () => {
    const bounds = computeLayersBounds(sampleLayers);
    const camera = fitBoundsToCamera(bounds, 800, 600, 40);
    const mid = projectToScreen([136.005, 36.0], camera, 800, 600);
    const hit = hitTestFeatures(mid, sampleLayers, camera, 800, 600, 12);
    expect(hit?.feature.id).toBe("l1");
  });
});
