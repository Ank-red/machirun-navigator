/** layerCatalog アダプタと @ankred/toolkit-machirun/layers 統合の単体テスト */

import { describe, expect, test } from "bun:test";
import {
  normalizeMapManifest,
  parseSafeGeoJson,
} from "@ankred/toolkit-machirun/layers";
import {
  classifyLayerFileName,
  createLegacyLayerMetaResolver,
  enrichFeatureCollectionProperties,
  formatLayerLabel,
} from "../src/core/layerCatalog.ts";

describe("layerCatalog", () => {
  test("ファイル名からカテゴリと日本語ラベルを自動分類する", () => {
    expect(classifyLayerFileName("BusRouteKamogai_1.json")).toBe("bus-route");
    expect(classifyLayerFileName("BusStopCircular_2.json")).toBe("bus-stop");
    expect(classifyLayerFileName("RoadMain_1.geojson")).toBe("road");
    expect(classifyLayerFileName("MachibayashiCityHall_13.json")).toBe(
      "public",
    );
    expect(classifyLayerFileName("TourSpots_19.json")).toBe("tourism");
    expect(classifyLayerFileName("StoreBBurger_32.json")).toBe("shop");

    expect(formatLayerLabel("BusRouteKamogai_1.json")).toBe("鴨飼線");
    expect(formatLayerLabel("TourSpots_19.json")).toBe("観光スポット");
  });

  test("normalizeMapManifest の resolveLegacyLayerMeta としてレガシー名を解決する", () => {
    const manifest = normalizeMapManifest(
      {
        schemaVersion: 1,
        layers: ["BusRouteKamogai_1.json", "StoreBBurger_32.json"],
      },
      {
        legacyBaseUrl: "/local-map/layers/",
        resolveLegacyLayerMeta:
          createLegacyLayerMetaResolver("/local-map/layers/"),
      },
    );
    expect(manifest.schemaVersion).toBe(2);
    expect(manifest.layers[0]?.name).toBe("鴨飼線");
    expect(manifest.layers[0]?.category).toBe("bus-route");
    expect(manifest.layers[0]?.url).toBe(
      "/local-map/layers/BusRouteKamogai_1.json",
    );
    expect(manifest.layers[1]?.category).toBe("shop");
    expect(manifest.layers[1]?.defaultVisible).toBe(false);
  });

  test("プロトタイプ汚染キーを拒否しレガシー地物名を補完する", () => {
    const polluted =
      '{"type":"FeatureCollection","features":[{"type":"Feature","properties":{"__proto__":{"polluted":true}},"geometry":{"type":"Point","coordinates":[136.0,36.0]}}]}';
    expect(() =>
      parseSafeGeoJson(polluted, { enforceLonLatBounds: true }),
    ).toThrow();

    const safeRaw = JSON.stringify({
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: { fid: 1, BusStopName: "市役所前" },
          geometry: { type: "Point", coordinates: [136.0, 36.0] },
        },
      ],
    });
    const parsed = parseSafeGeoJson(safeRaw, { enforceLonLatBounds: true });
    const enriched = enrichFeatureCollectionProperties(
      parsed,
      "stop-1",
      "バス停",
      "bus-stop",
    );
    expect(enriched.features[0]?.properties.name).toBe("市役所前");
    expect(enriched.features[0]?.properties.category).toBe("bus-stop");
  });
});
