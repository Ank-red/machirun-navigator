/** `aquarim` Vite 設定・検索カテゴリ・自動再探索・マルチモーダル経路・VR パネル状態の単体テスト */

import { describe, expect, test } from "bun:test";
import type {
  MapLayerSource,
  RouteEndpointOption,
  RoutePlan,
} from "@ankred/toolkit-machirun";
import { geoToWorld } from "@ankred/toolkit-machirun/geo";
import {
  AutoRerouteMonitor,
  buildRoadGraphFromGeoJson,
  estimateRemainingDurationSec,
  formatDistanceM,
  formatDurationSec,
} from "@ankred/toolkit-machirun/routing";
import { resolveVrMiniMapSize } from "@ankred/toolkit-machirun/vr-minimap";
import { aquarimVitePlugin } from "aquarim/vite";
import {
  applyCategoryChipLayerVisibility,
  applyInitialBasemapVisibility,
  buildSearchResultKey,
  isSearchablePlaceFeature,
  resolveSelectedFeatureHit,
  runNavigatorPlaceSearch,
  SEARCH_CATEGORY_ORDER,
  selectHighlightedSearchResults,
} from "../src/core/mapSearch.ts";
import { createFallbackCoordinateTransform } from "../src/core/mapSources.ts";
import {
  CURRENT_POSITION_ENDPOINT_ID,
  findNavigatorRoute,
  selectTransitLayers,
} from "../src/core/routingAdapter.ts";
import {
  buildNavigatorVrPanelState,
  defaultVrOverlayConfig,
  nextOrientationMode,
  nextTravelMode,
  normalizeVrOverlayConfig,
  resolveHeadLockedPlacementOptionId,
  VR_HEAD_LOCKED_PLACEMENT_OPTIONS,
  VR_MOUNT_PRESET_OPTIONS,
} from "../src/core/vrOverlay.ts";

function makePointLayer(
  id: string,
  name: string,
  category: MapLayerSource["entry"]["category"],
  lon: number,
  lat: number,
  featureName: string,
  visible = true,
): MapLayerSource {
  return {
    entry: { id, name, category, url: `/${id}.geojson` },
    visible,
    collection: {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          id: `${id}-f1`,
          geometry: { type: "Point", coordinates: [lon, lat] },
          properties: { name: featureName, category },
        },
      ],
    },
  };
}

describe("aquarimVitePlugin CSP safety", () => {
  test("injectZeroFouc: false 指定時はインラインスクリプトタグを注入しない", () => {
    const plugin = aquarimVitePlugin({ injectZeroFouc: false });
    expect(plugin.name).toBe("aquarim-vite-plugin");
    const sampleHtml =
      "<!doctype html><html><head><title>Navigator</title></head><body></body></html>";
    const output = plugin.transformIndexHtml(sampleHtml);
    expect(output).toBe(sampleHtml);
    expect(output).not.toContain("<script>");
  });
});

describe("mapSearch", () => {
  const sampleLayers: MapLayerSource[] = [
    {
      entry: {
        id: "Buildings_Machibayashi.json",
        name: "建物",
        category: "building",
        url: "/buildings.geojson",
      },
      visible: false,
      collection: { type: "FeatureCollection", features: [] },
    },
    {
      entry: {
        id: "Roads_Machibayashi.json",
        name: "道路",
        category: "road",
        url: "/roads.geojson",
      },
      visible: false,
      collection: { type: "FeatureCollection", features: [] },
    },
    {
      entry: {
        id: "BusRouteCircular_1.json",
        name: "循環線",
        category: "bus-route",
        url: "/bus-route.geojson",
      },
      visible: true,
      collection: {
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            id: "route-1",
            geometry: {
              type: "LineString",
              coordinates: [
                [136.0, 36.0],
                [136.004, 36.0],
              ],
            },
            properties: { name: "循環線", category: "bus-route" },
          },
        ],
      },
    },
    makePointLayer(
      "BusStopCircular_2.json",
      "バス停：循環線",
      "bus-stop",
      136.001,
      36.0,
      "市役所前バス停",
      true,
    ),
    makePointLayer(
      "MachibayashiCityHospitals_1.json",
      "病院",
      "public",
      136.002,
      36.001,
      "町林市民病院",
      true,
    ),
    makePointLayer(
      "KyobaraJinjacho_1.json",
      "神社庁",
      "public",
      136.003,
      36.001,
      "京原神社庁",
      false,
    ),
    makePointLayer(
      "TourSpots_1.json",
      "観光スポット",
      "tourism",
      136.003,
      36.002,
      "展望台",
      false,
    ),
    makePointLayer(
      "StoreConvenienceStoreSixTen_1.json",
      "シクステン",
      "shop",
      136.002,
      36.0,
      "シクステン中央店",
      false,
    ),
    makePointLayer(
      "StoreBBurger_1.json",
      "Bバーガー",
      "shop",
      136.0025,
      36.0,
      "Bバーガー駅前店",
      false,
    ),
    makePointLayer(
      "StoreTaishoOil_1.json",
      "大正石油",
      "shop",
      136.0015,
      36.002,
      "大正石油SS",
      false,
    ),
  ];

  test("初期表示では Buildings_Machibayashi と Roads_Machibayashi のみ表示する", () => {
    const initialized = applyInitialBasemapVisibility(sampleLayers);
    const visibleIds = initialized
      .filter((layer) => layer.visible)
      .map((layer) => layer.entry.id);
    expect(visibleIds).toEqual([
      "Buildings_Machibayashi.json",
      "Roads_Machibayashi.json",
    ]);
  });

  test("バス路線・停留所チップの ON/OFF に連動して bus-route レイヤー可視性を切り替える", () => {
    const initialized = applyInitialBasemapVisibility(sampleLayers);
    const transitOn = applyCategoryChipLayerVisibility(
      initialized,
      "bus-transit",
    );
    expect(
      transitOn.find((l) => l.entry.category === "bus-route")?.visible,
    ).toBe(true);

    const transitOff = applyCategoryChipLayerVisibility(transitOn, null);
    expect(
      transitOff.find((l) => l.entry.category === "bus-route")?.visible,
    ).toBe(false);
  });

  test("6 カテゴリチップで店舗・公共・観光/神社・バス停を横断分類検索できる", () => {
    expect(
      runNavigatorPlaceSearch(sampleLayers, "", "public-hospital").map(
        (r) => r.feature.properties.name,
      ),
    ).toContain("町林市民病院");

    const shoppingNames = runNavigatorPlaceSearch(
      sampleLayers,
      "",
      "shopping",
    ).map((r) => r.feature.properties.name);
    expect(shoppingNames).toEqual(["シクステン中央店"]);

    const diningNames = runNavigatorPlaceSearch(sampleLayers, "", "dining").map(
      (r) => r.feature.properties.name,
    );
    expect(diningNames).toEqual(["Bバーガー駅前店"]);

    const gasNames = runNavigatorPlaceSearch(sampleLayers, "", "gas").map(
      (r) => r.feature.properties.name,
    );
    expect(gasNames).toEqual(["大正石油SS"]);

    const tourismNames = runNavigatorPlaceSearch(
      sampleLayers,
      "",
      "tourism-shrine",
    ).map((r) => r.feature.properties.name);
    expect(tourismNames).toContain("展望台");
    expect(tourismNames).toContain("京原神社庁");

    const busResults = runNavigatorPlaceSearch(sampleLayers, "", "bus-transit");
    const highlighted = selectHighlightedSearchResults(
      busResults,
      "bus-transit",
    );
    expect(highlighted.every((r) => r.category === "bus-stop")).toBe(true);
  });

  test("入口アンカー（featureKind: entrance）除外・日本語同義語検索・路線名のみの無関係バス停除外・クリック逆引き解決が機能する", () => {
    const extendedLayers: MapLayerSource[] = [
      ...sampleLayers,
      makePointLayer(
        "StoreCafeSato_31",
        "Cafe砂糖",
        "shop",
        136.0022,
        36.0005,
        "Cafe砂糖 熊土店",
        false,
      ),
      {
        entry: {
          id: "BusStopHospitalLine",
          name: "バス停：熱凪線（病院経由）",
          category: "bus-stop",
          url: "/stops.geojson",
        },
        visible: false,
        collection: {
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              id: "stop-1",
              geometry: { type: "Point", coordinates: [136.001, 36.001] },
              properties: {
                name: "鬼元",
                BusStopName: "鬼元",
                category: "bus-stop",
                routeName: "熱凪線 町林中央病院 鋸倉経由",
              },
            },
            {
              type: "Feature",
              id: "stop-2",
              geometry: { type: "Point", coordinates: [136.002, 36.001] },
              properties: {
                name: "町林市民病院前",
                BusStopName: "町林市民病院前",
                category: "bus-stop",
                routeName: "熱凪線 町林中央病院 鋸倉経由",
              },
            },
          ],
        },
      },
      {
        entry: {
          id: "Entrances_Machibayashi",
          name: "施設入口候補",
          category: "landmark",
          url: "/entrances.geojson",
        },
        visible: false,
        collection: {
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              id: "entrance:1",
              geometry: { type: "Point", coordinates: [136.002, 36.001] },
              properties: {
                name: "町林市民病院 入口候補",
                category: "landmark",
                featureKind: "entrance",
                targetFeatureName: "町林市民病院",
              },
            },
          ],
        },
      },
    ];

    const entranceFeature =
      extendedLayers[extendedLayers.length - 1]?.collection.features[0];
    expect(entranceFeature).toBeDefined();
    if (entranceFeature) {
      expect(
        isSearchablePlaceFeature("Entrances_Machibayashi", entranceFeature),
      ).toBe(false);
    }

    const cafeHits = runNavigatorPlaceSearch(extendedLayers, "カフェ", null);
    expect(cafeHits.map((r) => r.feature.properties.name)).toEqual([
      "Cafe砂糖 熊土店",
    ]);

    const gasHits = runNavigatorPlaceSearch(
      extendedLayers,
      "ガソリンスタンド",
      null,
    );
    expect(gasHits.map((r) => r.feature.properties.name)).toEqual([
      "大正石油SS",
    ]);

    const hospitalHits = runNavigatorPlaceSearch(extendedLayers, "病院", null);
    const hospitalHitNames = hospitalHits.map((r) => r.feature.properties.name);
    expect(hospitalHitNames).toContain("町林市民病院");
    expect(hospitalHitNames).toContain("町林市民病院前");
    expect(hospitalHitNames).not.toContain("鬼元");
    expect(hospitalHitNames).not.toContain("町林市民病院 入口候補");

    if (entranceFeature) {
      const resolved = resolveSelectedFeatureHit(
        {
          layerId: "Entrances_Machibayashi",
          feature: entranceFeature,
          distancePx: 4,
          geometryType: "Point",
        },
        extendedLayers,
      );
      expect(resolved?.feature.properties.name).toBe("町林市民病院");
      expect(resolved?.layerId).toBe("MachibayashiCityHospitals_1.json");
    }
  });

  test("同一レイヤー・同名・重複 ID やカテゴリチップでも描画キーが重複しない", () => {
    expect(new Set(SEARCH_CATEGORY_ORDER).size).toBe(
      SEARCH_CATEGORY_ORDER.length,
    );

    const dupLayer: MapLayerSource = {
      entry: {
        id: "TourSpots_1.json",
        name: "観光スポット",
        category: "tourism",
        url: "/spots.geojson",
      },
      visible: true,
      collection: {
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            id: "dup-id",
            geometry: { type: "Point", coordinates: [136.0, 36.0] },
            properties: { name: "熱凪海岸" },
          },
          {
            type: "Feature",
            id: "dup-id",
            geometry: { type: "Point", coordinates: [136.001, 36.0] },
            properties: { name: "熱凪海岸" },
          },
          {
            type: "Feature",
            geometry: { type: "Point", coordinates: [136.002, 36.0] },
            properties: { name: "熱凪海岸" },
          },
          {
            type: "Feature",
            geometry: { type: "Point", coordinates: [136.003, 36.0] },
            properties: { name: "熱凪海岸" },
          },
        ],
      },
    };

    const dupResults = runNavigatorPlaceSearch([dupLayer], "熱凪", null);
    expect(dupResults.length).toBe(4);
    const keys = dupResults.map((item, index) =>
      buildSearchResultKey(item, String(item.feature.properties.name), index),
    );
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe("navigationMonitor", () => {
  const baseProgress = (deviationM: number, isArrived = false) => ({
    snappedPoint: { x: 0, y: 0, z: 0 },
    edgeId: "e1",
    distanceAlongRouteM: 0,
    remainingDistanceM: 100,
    nextStepIndex: 0,
    distanceToNextStepM: 50,
    deviationM,
    isOffRoute: deviationM > 15,
    isArrived,
  });

  test("時間基準（2.5s 継続 + 3 回連続）で deviationM > 35m の時のみクールダウン付き自動再探索を発動する", () => {
    const monitor = new AutoRerouteMonitor({
      thresholdM: 35,
      requiredConsecutiveCount: 3,
      minSustainedMs: 2_500,
      cooldownMs: 10_000,
    });

    // 30Hz（33ms 間隔）の瞬間逸脱 3 回 = 66ms では暴発しない
    expect(monitor.evaluate(baseProgress(40), 1000, true)).toBe(false);
    expect(monitor.evaluate(baseProgress(40), 1033, true)).toBe(false);
    expect(monitor.evaluate(baseProgress(40), 1066, true)).toBe(false);
    // 閾値以下でリセット
    expect(monitor.evaluate(baseProgress(35), 2000, true)).toBe(false);
    expect(monitor.consecutiveCount).toBe(0);

    // 2.5s 以上継続かつ 3 回以上で発動
    expect(monitor.evaluate(baseProgress(36), 4000, true)).toBe(false);
    expect(monitor.evaluate(baseProgress(42), 5500, true)).toBe(false);
    expect(monitor.evaluate(baseProgress(50), 6600, true)).toBe(true);

    // クールダウン中は発動せずカウントも蓄積しない
    expect(monitor.evaluate(baseProgress(50), 7000, true)).toBe(false);
    expect(monitor.evaluate(baseProgress(50), 9000, true)).toBe(false);
    expect(monitor.evaluate(baseProgress(50), 12_000, true)).toBe(false);
    expect(monitor.consecutiveCount).toBe(0);

    // クールダウン経過直後 1 回目では発動せず、改めて 2.5s 継続後に再発動する
    expect(monitor.evaluate(baseProgress(50), 17_000, true)).toBe(false);
    expect(monitor.evaluate(baseProgress(50), 18_500, true)).toBe(false);
    expect(monitor.evaluate(baseProgress(50), 19_600, true)).toBe(true);
    // 到着済み時は発動しない
    expect(monitor.evaluate(baseProgress(50, true), 30_000, true)).toBe(false);
  });

  test("距離・所要時間・残り時間比率を整形できる", () => {
    expect(formatDistanceM(42.4)).toBe("42 m");
    expect(formatDistanceM(1250)).toBe("1.3 km");
    expect(formatDurationSec(45)).toBe("1 分未満");
    expect(formatDurationSec(180)).toBe("約 3 分");
    const plan: RoutePlan = {
      points: [],
      nodeIds: [],
      edgeIds: [],
      totalDistanceM: 1000,
      steps: [],
      estimatedDurationSec: 200,
    };
    expect(estimateRemainingDurationSec(plan, baseProgress(0))).toBeCloseTo(20);
  });
});

describe("routingAdapter multimodal & current position", () => {
  test("現在地予約 ID と walking / transit モードで経路探索できる", () => {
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
          name: "幹線",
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
          id: "bus-route-1",
          name: "循環線",
          category: "bus-route",
          url: "/bus.geojson",
        },
        visible: false,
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
              properties: { name: "循環線" },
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
        visible: false,
        collection: {
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              id: "s1",
              geometry: { type: "Point", coordinates: [136.0, 36.0] },
              properties: { name: "市役所前" },
            },
            {
              type: "Feature",
              id: "s2",
              geometry: { type: "Point", coordinates: [136.005, 36.005] },
              properties: { name: "町林駅" },
            },
          ],
        },
      },
    ];

    const graph = buildRoadGraphFromGeoJson(
      layers
        .filter((l) => l.entry.category === "road")
        .map((l) => ({ layerId: l.entry.id, collection: l.collection })),
      { coordinateTransform: transform, snapToleranceM: 2.5 },
    );
    const startWorld = geoToWorld({ lon: 136.0, lat: 36.0 }, transform);
    const routeEndpoints: RouteEndpointOption[] = [
      {
        id: "s1",
        label: "市役所前",
        point: startWorld,
        is2D: true,
      },
      {
        id: "s2",
        label: "町林駅",
        point: geoToWorld({ lon: 136.005, lat: 36.005 }, transform),
        is2D: true,
      },
    ];

    // 現在地未取得時は null
    expect(
      findNavigatorRoute(graph, CURRENT_POSITION_ENDPOINT_ID, "s2", {
        mode: "driving",
        currentPosition: null,
        routeEndpoints,
      }),
    ).toBeNull();

    const walkPlan = findNavigatorRoute(
      graph,
      CURRENT_POSITION_ENDPOINT_ID,
      "s2",
      { mode: "walking", currentPosition: startWorld, routeEndpoints },
    );
    expect(walkPlan).not.toBeNull();
    expect(walkPlan!.travelMode).toBe("walking");

    const transitPlan = findNavigatorRoute(
      graph,
      CURRENT_POSITION_ENDPOINT_ID,
      "s2",
      {
        mode: "transit",
        currentPosition: startWorld,
        routeEndpoints,
        transitLayers: selectTransitLayers(layers),
        coordinateTransform: transform,
      },
    );
    expect(transitPlan).not.toBeNull();
    expect(transitPlan!.totalDistanceM).toBeGreaterThan(100);
  });
});

describe("vrOverlay helpers", () => {
  test("ナビ状態から VR パネル同期データを生成し、モード切替ヘルパーが循環する", () => {
    expect(nextOrientationMode("north-up")).toBe("heading-up");
    expect(nextOrientationMode("heading-up")).toBe("north-up");
    expect(nextTravelMode("driving")).toBe("transit");
    expect(nextTravelMode("transit")).toBe("walking");
    expect(nextTravelMode("walking")).toBe("driving");

    const defaults = defaultVrOverlayConfig();
    expect(defaults.headLocked.side).toBe("right");
    expect(defaults.headLocked.infoPosition).toBe("oppositeSide");
    expect(resolveHeadLockedPlacementOptionId(defaults.headLocked)).toBe(
      "opposite",
    );
    expect(
      resolveHeadLockedPlacementOptionId({
        side: "right",
        infoPosition: "above",
      }),
    ).toBe("rightInline");
    expect(
      resolveHeadLockedPlacementOptionId({
        side: "left",
        infoPosition: "above",
      }),
    ).toBe("left");
    expect(resolveVrMiniMapSize("wrist")).toEqual({
      widthPx: 464,
      heightPx: 471,
    });
    expect(resolveVrMiniMapSize("headLocked")).toEqual({
      widthPx: 472,
      heightPx: 340,
    });
    expect(VR_MOUNT_PRESET_OPTIONS.map((o) => o.value)).toEqual([
      "leftInnerWrist",
      "leftBackHand",
      "leftForearm",
      "rightInnerWrist",
    ]);
    expect(VR_HEAD_LOCKED_PLACEMENT_OPTIONS.map((o) => o.id)).toEqual([
      "opposite",
      "rightInline",
      "left",
    ]);

    const normalized = normalizeVrOverlayConfig({ placement: "headLocked" });
    expect(normalized.placement).toBe("headLocked");
    expect(normalized.mountPreset).toBe(defaults.mountPreset);
    expect(normalized.headLocked.infoPosition).toBe("oppositeSide");

    const panel = buildNavigatorVrPanelState({
      routePlan: {
        points: [],
        nodeIds: [],
        edgeIds: [],
        totalDistanceM: 1200,
        estimatedDurationSec: 180,
        steps: [
          {
            index: 0,
            maneuver: "right",
            distanceM: 300,
            instruction: "右折してください",
            point: { x: 0, y: 0, z: 0 },
            turnAngleDeg: 90,
            transitLineName: "循環線",
          },
        ],
      },
      routeProgress: {
        snappedPoint: { x: 0, y: 0, z: 0 },
        edgeId: "e1",
        distanceAlongRouteM: 200,
        remainingDistanceM: 1000,
        nextStepIndex: 0,
        distanceToNextStepM: 120,
        deviationM: 2,
        isOffRoute: false,
        isArrived: false,
      },
      destinationLabel: "町林駅",
      travelMode: "transit",
      orientationMode: "heading-up",
      currentPosition: {
        timestampMs: 1000,
        x: 0,
        y: 0,
        z: 0,
        yawDeg: 90.4,
        speedMps: 10,
        source: "osc",
        sampleCount: 5,
        headingCalibrated: true,
      },
      oscListening: true,
      canReroute: true,
    });

    expect(panel.nextInstruction).toBe("120 m 先 右折してください");
    expect(panel.destinationLabel).toBe("町林駅 (循環線)");
    expect(panel.remainingDistanceText).toBe("1.0 km");
    expect(panel.etaText).toBe("約 3 分");
    expect(panel.headingDeg).toBe(90);
    expect(panel.headingCalibrated).toBe(true);
    expect(panel.speedKmh).toBe(36);
    expect(panel.oscConnected).toBe(true);

    const waitingPanel = buildNavigatorVrPanelState({
      routePlan: null,
      routeProgress: null,
      destinationLabel: "",
      travelMode: "driving",
      orientationMode: "heading-up",
      currentPosition: null,
      oscListening: false,
      canReroute: false,
    });
    expect(waitingPanel.nextInstruction).toBe("VRChat 位置待機中");

    const idleConnectedPanel = buildNavigatorVrPanelState({
      routePlan: null,
      routeProgress: null,
      destinationLabel: "",
      travelMode: "driving",
      orientationMode: "heading-up",
      currentPosition: null,
      oscListening: true,
      canReroute: false,
    });
    expect(idleConnectedPanel.nextInstruction).toBe("現在地マップ");
  });
});
