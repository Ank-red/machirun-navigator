/** layerCatalog の自動分類・プロトタイプ汚染拒否・非有限座標拒否の単体テスト */

import { describe, expect, test } from "bun:test";
import {
  classifyLayerFileName,
  formatLayerLabel,
  parseGeoJsonText,
} from "../src/core/layerCatalog.ts";

describe("layerCatalog", () => {
  test("ファイル名からカテゴリと日本語ラベルを自動分類する", () => {
    expect(classifyLayerFileName("BusRouteKamogai_1.json")).toBe("bus-route");
    expect(classifyLayerFileName("BusStopCircular_2.json")).toBe("bus-stop");
    expect(classifyLayerFileName("MachibayashiCityHall_13.json")).toBe(
      "public",
    );
    expect(classifyLayerFileName("TourSpots_19.json")).toBe("tourism");
    expect(classifyLayerFileName("StoreBBurger_32.json")).toBe("shop");

    expect(formatLayerLabel("BusRouteKamogai_1.json")).toBe("鴨飼線");
    expect(formatLayerLabel("TourSpots_19.json")).toBe("観光スポット");
  });

  test("プロトタイプ汚染キーをプロパティから排除する", () => {
    const raw = JSON.stringify({
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: JSON.parse(
            '{"fid":"1","BusStopName":"安全バス停","__proto__":{"polluted":true},"constructor":{"bad":1}}',
          ),
          geometry: { type: "Point", coordinates: [136.0, 36.0] },
        },
      ],
    });
    const features = parseGeoJsonText(raw, "test");
    expect(features.length).toBe(1);
    expect(features[0]?.label).toBe("安全バス停");
    expect(Object.hasOwn(features[0]!.properties, "__proto__")).toBe(false);
    expect(Object.hasOwn(features[0]!.properties, "constructor")).toBe(false);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  test("範囲外・非有限座標や壊れた JSON を安全に拒否する", () => {
    expect(parseGeoJsonText("{broken json", "test")).toEqual([]);

    const outOfRange = JSON.stringify({
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: { Name: "異常座標" },
          geometry: { type: "Point", coordinates: [999, 36] },
        },
        {
          type: "Feature",
          properties: { Name: "null座標" },
          geometry: { type: "Point", coordinates: [null, 36] },
        },
        {
          type: "Feature",
          properties: { Name: "正常座標" },
          geometry: { type: "Point", coordinates: [136.0, 36.0] },
        },
      ],
    });
    const features = parseGeoJsonText(outOfRange, "test");
    expect(features.length).toBe(1);
    expect(features[0]?.label).toBe("正常座標");
  });
});
