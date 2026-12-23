/** 単一 DOM タブバー・境界クランプ・再読込時視点保持・向き一致・設定ダイアログ統合・鉄道レイヤーの単体テスト */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { MapLayerSource, MapManifestV2 } from "@ankred/toolkit-machirun";
import { buildSettingsChangelogReleases } from "../src/core/changelog.ts";
import {
  classifyLayerFileName,
  formatLayerLabel,
} from "../src/core/layerCatalog.ts";
import { applyInitialBasemapVisibility } from "../src/core/mapSearch.ts";
import { createFallbackCoordinateTransform } from "../src/core/mapSources.ts";
import {
  clampCenterToBounds,
  computeOrientationToggle,
  createWorldSquareGeoBounds,
  mergeReloadedLayerVisibility,
  resolveManifestBasemaps,
  resolveMapMaxBounds,
  resolveNextBasemapId,
  resolveReloadViewportDecision,
} from "../src/core/mapViewport.ts";
import {
  buildNavigationItems,
  buildSettingsCategories,
  sanitizeWorkspaceTab,
} from "../src/core/settingsCategories.ts";

const REPO_ROOT = resolve(import.meta.dir, "..");

function makeDummyLayer(
  id: string,
  category: MapLayerSource["entry"]["category"],
  visible = false,
  lon = 136.0,
  lat = 36.0,
): MapLayerSource {
  return {
    entry: { id, name: id, category, url: `/${id}.geojson` },
    visible,
    collection: {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          id: `${id}-f1`,
          geometry: { type: "Point", coordinates: [lon, lat] },
          properties: { name: id, category },
        },
      ],
    },
  };
}

describe("単一 DOM ナビゲーション & 設定ダイアログ統合", () => {
  test("Web 版とデスクトップ版でナビゲーション項目および設定カテゴリが正しく出し分けられる", () => {
    expect(buildNavigationItems(false).map((item) => item.id)).toEqual([
      "explore",
      "route",
      "layers",
      "settings",
    ]);
    expect(buildNavigationItems(true).map((item) => item.id)).toEqual([
      "explore",
      "route",
      "layers",
      "desktop",
      "settings",
    ]);

    expect(sanitizeWorkspaceTab("desktop", false)).toBe("explore");
    expect(sanitizeWorkspaceTab("desktop", true)).toBe("desktop");

    expect(buildSettingsCategories(false).map((item) => item.id)).toEqual([
      "map",
      "about",
    ]);
    expect(buildSettingsCategories(true).map((item) => item.id)).toEqual([
      "map",
      "vr",
      "integration",
      "about",
    ]);
  });

  test("AppNavBar は単一 DOM の <nav aria-label='ナビゲーション'> のみで CSS Grid 配置切替する", () => {
    const source = readFileSync(
      resolve(REPO_ROOT, "src/components/AppNavBar.svelte"),
      "utf8",
    );
    const navMatches = source.match(/<nav\b/g) ?? [];
    expect(navMatches.length).toBe(1);
    expect(source).toContain('aria-label="ナビゲーション"');
    expect(source).toContain("grid-row: 1;");
    expect(source).toContain("grid-row: 2;");
    expect(source).not.toContain("display: none");
  });

  test("AppSettingsDialog が共通 SettingsDialog / SettingsAboutPanel を統合し、MapNavHudBanner が aria-pressed を持つ", () => {
    const settingsSrc = readFileSync(
      resolve(REPO_ROOT, "src/views/AppSettingsDialog.svelte"),
      "utf8",
    );
    expect(settingsSrc).toContain("SettingsDialog");
    expect(settingsSrc).toContain("SettingsAboutPanel");
    expect(settingsSrc).toContain("@ankred/toolkit-ui/svelte");

    const hudSrc = readFileSync(
      resolve(REPO_ROOT, "src/views/MapNavHudBanner.svelte"),
      "utf8",
    );
    expect(hudSrc).toContain('aria-pressed={orientationMode === "heading-up"}');

    const titlebarSrc = readFileSync(
      resolve(REPO_ROOT, "src/components/BarTitle.svelte"),
      "utf8",
    );
    expect(titlebarSrc).toContain('position="flow"');
  });

  test("変更履歴変換が内部コミット（Dev:）を除外しバージョン単位へ整形する", () => {
    const releases = buildSettingsChangelogReleases([
      {
        hash: "111",
        date: "2026-12-23",
        subject: "Dev: バージョンを v1.0.4 へ更新",
        versionTag: "1.0.4",
      },
      {
        hash: "222",
        date: "2026-12-23",
        subject: "Add: 背景地図の切替に対応",
      },
      {
        hash: "333",
        date: "2026-12-22",
        subject: "Fix: 地図更新時の表示位置を保持",
        versionTag: "1.0.3",
      },
      {
        hash: "444",
        date: "2026-12-22",
        subject: "Dev: テストを追加",
      },
    ]);
    expect(releases).toHaveLength(2);
    expect(releases[0]?.version).toBe("1.0.4");
    expect(releases[0]?.commits).toEqual([
      { message: "Add: 背景地図の切替に対応" },
    ]);
    expect(releases[1]?.version).toBe("1.0.3");
    expect(releases[1]?.commits).toEqual([
      { message: "Fix: 地図更新時の表示位置を保持" },
    ]);
  });
});

describe("境界クランプ・視点保持・向き切替・鉄道レイヤー", () => {
  const transform = createFallbackCoordinateTransform({
    minLon: 135.98,
    maxLon: 136.02,
    minLat: 35.98,
    maxLat: 36.02,
  });

  test("resolveMapMaxBounds はマニフェスト bounds 優先、未定義時は 3000×3000m 範囲へフォールバックする", () => {
    const manifestBounds = {
      minLon: 135.99,
      minLat: 35.99,
      maxLon: 136.01,
      maxLat: 36.01,
    };
    const resolvedWithManifest = resolveMapMaxBounds(
      manifestBounds,
      transform,
      [],
    );
    expect(resolvedWithManifest).toEqual(manifestBounds);

    const fallbackSquare = createWorldSquareGeoBounds(transform, 1500);
    const resolvedFallback = resolveMapMaxBounds(undefined, transform, []);
    expect(resolvedFallback).toEqual(fallbackSquare);
    expect(resolvedFallback.maxLon - resolvedFallback.minLon).toBeGreaterThan(
      0.02,
    );
    expect(resolvedFallback.maxLat - resolvedFallback.minLat).toBeGreaterThan(
      0.02,
    );

    const extended = resolveMapMaxBounds(manifestBounds, transform, [
      makeDummyLayer("far", "landmark", true, 136.03, 36.03),
    ]);
    expect(extended.maxLon).toBeCloseTo(136.03);
    expect(extended.maxLat).toBeCloseTo(36.03);
  });

  test("clampCenterToBounds は境界外側余白比率を超えてパンできないようクランプする", () => {
    const bounds = {
      minLon: 135.99,
      minLat: 35.99,
      maxLon: 136.01,
      maxLat: 36.01,
    };
    const clampedHigh = clampCenterToBounds(
      { lon: 137.0, lat: 37.0 },
      bounds,
      0.15,
    );
    expect(clampedHigh.lon).toBeCloseTo(136.01 + 0.02 * 0.15);
    expect(clampedHigh.lat).toBeCloseTo(36.01 + 0.02 * 0.15);

    const clampedLow = clampCenterToBounds(
      { lon: 135.0, lat: 35.0 },
      bounds,
      0.15,
    );
    expect(clampedLow.lon).toBeCloseTo(135.99 - 0.02 * 0.15);
    expect(clampedLow.lat).toBeCloseTo(35.99 - 0.02 * 0.15);
  });

  test("resolveReloadViewportDecision は初回のみフィットし、再読込時は center/zoom/bearingDeg を完全保持する", () => {
    const bounds = {
      minLon: 135.98,
      minLat: 35.98,
      maxLon: 136.02,
      maxLat: 36.02,
    };
    const initial = resolveReloadViewportDecision({
      hasInitializedViewport: false,
      current: { center: { lon: 0, lat: 0 }, zoom: 10, bearingDeg: 45 },
      bundleCenter: { lon: 136.0, lat: 36.0 },
      bundleZoom: 14.5,
      maxBounds: bounds,
    });
    expect(initial.shouldFitInitialBounds).toBe(true);
    expect(initial.hasInitializedViewport).toBe(true);
    expect(initial.camera).toEqual({
      center: { lon: 136.0, lat: 36.0 },
      zoom: 14.5,
      bearingDeg: 0,
    });

    const reloaded = resolveReloadViewportDecision({
      hasInitializedViewport: true,
      preserveViewport: true,
      current: {
        center: { lon: 136.005, lat: 36.002 },
        zoom: 17.2,
        bearingDeg: 128,
      },
      bundleCenter: { lon: 136.0, lat: 36.0 },
      bundleZoom: 14.0,
      maxBounds: bounds,
    });
    expect(reloaded.shouldFitInitialBounds).toBe(false);
    expect(reloaded.camera).toEqual({
      center: { lon: 136.005, lat: 36.002 },
      zoom: 17.2,
      bearingDeg: 128,
    });
  });

  test("mergeReloadedLayerVisibility は再読込時にユーザーのレイヤー表示切替を保持する", () => {
    const prev = [
      makeDummyLayer("roads", "road", true),
      makeDummyLayer("shop", "shop", true),
      makeDummyLayer("rail", "railway", false),
    ];
    const next = [
      makeDummyLayer("roads", "road", true),
      makeDummyLayer("shop", "shop", false),
      makeDummyLayer("rail", "railway", true),
    ];
    const merged = mergeReloadedLayerVisibility(next, prev, true);
    expect(merged.map((layer) => layer.visible)).toEqual([true, true, false]);
  });

  test("背景レイヤー解決と既存選択維持が正しく動作する", () => {
    const manifestWithTiles: MapManifestV2 = {
      schemaVersion: 2,
      generatedAt: "2026-12-23T00:00:00Z",
      layers: [],
      tiles: [
        {
          id: "ortho",
          name: "航空写真",
          tileUrlTemplate: "https://example.com/{z}/{x}/{y}.webp",
          minZoom: 10,
          maxZoom: 18,
        },
      ],
    };
    const fallbackBasemaps = resolveManifestBasemaps(manifestWithTiles);
    expect(fallbackBasemaps).toHaveLength(1);
    expect(fallbackBasemaps[0]?.kind).toBe("xyz");
    expect(fallbackBasemaps[0]?.isDefault).toBe(true);

    const basemaps = [
      {
        id: "vector",
        label: "標準地図",
        kind: "vector" as const,
        isDefault: true,
      },
      {
        id: "aerial",
        label: "航空写真",
        kind: "xyz" as const,
        url: "https://example.com/{z}/{x}/{y}.png",
      },
    ];
    expect(resolveNextBasemapId(basemaps, "aerial", "vector")).toBe("aerial");
    expect(resolveNextBasemapId(basemaps, "missing", "vector")).toBe("vector");
  });

  test("computeOrientationToggle は north-up / heading-up と bearingDeg を正確に同期する", () => {
    const toHeading = computeOrientationToggle("north-up", 0, {
      timestampMs: 1,
      x: 0,
      y: 0,
      z: 0,
      yawDeg: -30,
      speedMps: 0,
      source: "osc",
      sampleCount: 1,
    });
    expect(toHeading).toEqual({
      orientationMode: "heading-up",
      bearingDeg: 330,
    });

    const toNorth = computeOrientationToggle("heading-up", 330, null);
    expect(toNorth).toEqual({
      orientationMode: "north-up",
      bearingDeg: 0,
    });
  });

  test("鉄道線レイヤーが railway カテゴリとして分類・初期可視化される", () => {
    expect(classifyLayerFileName("RailwayMachibayashi_1.json")).toBe("railway");
    expect(formatLayerLabel("RailwayMachibayashi_1.json")).toBe("鉄道路線");

    const layers = applyInitialBasemapVisibility([
      makeDummyLayer("Buildings_Machibayashi.json", "building", false),
      makeDummyLayer("Roads_Machibayashi.json", "road", false),
      makeDummyLayer("Railway_Machibayashi.json", "railway", false),
      makeDummyLayer("StoreDemo.json", "shop", true),
    ]);
    expect(
      layers.filter((layer) => layer.visible).map((layer) => layer.entry.id),
    ).toEqual([
      "Buildings_Machibayashi.json",
      "Roads_Machibayashi.json",
      "Railway_Machibayashi.json",
    ]);
  });
});
