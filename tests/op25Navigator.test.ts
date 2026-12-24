/** 第 25 次作戦回帰テスト: 構造刷新・幹線優先・transit 非徒歩化・ID 衝突防止・IPC パス排除・ヘッダ・Runes Store 契約 */

import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { RoadGraph, RouteEndpointOption } from "@ankred/toolkit-machirun";
import { resolveGlobalShortcutAction } from "../src/core/keyboardShortcuts.ts";
import {
  buildPinnedEndpointId,
  CURRENT_POSITION_ENDPOINT_ID,
  findNavigatorRoute,
} from "../src/core/routingAdapter.ts";
import { normalizeVrOverlayConfig } from "../src/core/vrOverlay.ts";

const REPO_ROOT = resolve(import.meta.dir, "..");

describe("op25 Navigator regression tests", () => {
  test("buildPinnedEndpointId は別レイヤーで同一 feature.id でも衝突しない", () => {
    const idA = buildPinnedEndpointId("layer-shop", "42", 10, 20);
    const idB = buildPinnedEndpointId("layer-public", "42", 10, 20);
    expect(idA).toBe("hit:layer-shop:42");
    expect(idB).toBe("hit:layer-public:42");
    expect(idA).not.toBe(idB);
  });

  test("幹線優先（12.5m/s vs 10m/s）が有効化され、施設出発時は startYawDeg を無視する", () => {
    const graph: RoadGraph = {
      schemaVersion: 1,
      nodes: [
        { id: "a", layerId: "Roads", x: 0, y: 0, z: 0 },
        { id: "b", layerId: "Roads", x: 200, y: 0, z: 0 },
        { id: "c", layerId: "Roads", x: 100, y: 0, z: 12 },
        { id: "d", layerId: "Roads", x: 100, y: 0, z: -12 },
      ],
      edges: [
        // 北回り: 一般道（10m/s）で少し短い（約 201.4m → 約 20.1s）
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
        // 南回り: 幹線道路（12.5m/s）で少し長い（約 212m → 約 17.0s）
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

    // 幹線優先により 17.0s の arterial 側が選ばれる
    const drivingPlan = findNavigatorRoute(graph, "poi:a", "poi:b", {
      mode: "driving",
      routeEndpoints: endpoints,
      startYawDeg: 0, // 施設出発時は無視される
    });
    expect(drivingPlan).not.toBeNull();
    expect(drivingPlan!.edgeIds.some((id) => id.startsWith("arterial"))).toBe(
      true,
    );

    // transit 経路が無い場合は無言で徒歩へ落とさず null を返す
    const transitPlan = findNavigatorRoute(graph, "poi:a", "poi:b", {
      mode: "transit",
      routeEndpoints: endpoints,
      transitLayers: [],
    });
    expect(transitPlan).toBeNull();

    // 現在地未設定でも施設同士なら探索できる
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

  test("keyboardShortcuts は defaultPrevented: true のキーイベントを処理しない", () => {
    expect(
      resolveGlobalShortcutAction(
        {
          key: "Escape",
          ctrlKey: false,
          metaKey: false,
          altKey: false,
          shiftKey: false,
          defaultPrevented: true,
          target: null,
        },
        {
          settingsOpen: true,
          selectedHitOpen: true,
          drawerOpen: true,
          searchActive: true,
          searchInputFocused: true,
        },
      ),
    ).toEqual({ type: "none" });
  });

  test("Runes Store 再編・二重探索廃止・_headers・Web/Tauri 分離契約を満たす", () => {
    expect(
      existsSync(resolve(REPO_ROOT, "src/states/navigatorState.svelte.ts")),
    ).toBe(false);
    expect(existsSync(resolve(REPO_ROOT, "src/core/changelog.ts"))).toBe(false);
    expect(existsSync(resolve(REPO_ROOT, "public/_headers"))).toBe(true);

    const headers = readFileSync(resolve(REPO_ROOT, "public/_headers"), "utf8");
    expect(headers).toContain("X-Content-Type-Options");
    expect(headers).toContain("X-Frame-Options");
    expect(headers).toContain("Referrer-Policy");
    expect(headers).toContain("Permissions-Policy");
    expect(headers).toContain("Cross-Origin-Opener-Policy");

    const routeStoreSrc = readFileSync(
      resolve(REPO_ROOT, "src/states/routeStore.svelte.ts"),
      "utf8",
    );
    expect(routeStoreSrc).toContain("自動再検索に失敗しました");
    expect(routeStoreSrc).toContain("this.progress = null;");
    expect(routeStoreSrc).toContain("allowTransitWalkFallback: false");
    expect(routeStoreSrc).toContain("previousProgress: this.progress");

    const mapStoreSrc = readFileSync(
      resolve(REPO_ROOT, "src/states/mapStore.svelte.ts"),
      "utf8",
    );
    expect(mapStoreSrc).toContain("#requestSeq");
    expect(mapStoreSrc).toContain("if (!options.bustCache && this.loading)");

    const appSrc = readFileSync(resolve(REPO_ROOT, "src/App.svelte"), "utf8");
    expect(appSrc).not.toContain("void navState.");

    const mapViewSrc = readFileSync(
      resolve(REPO_ROOT, "src/views/Map.svelte"),
      "utf8",
    );
    expect(mapViewSrc).not.toContain("lastAutoSearchKey");
    expect(mapViewSrc).not.toContain("syncSearchReferencePoint");

    const viteSrc = readFileSync(resolve(REPO_ROOT, "vite.config.ts"), "utf8");
    expect(viteSrc).toContain("disable: isTauriBuild");
    expect(viteSrc).toContain("__IS_TAURI_BUILD__");
    expect(viteSrc).toContain('"README/**"');
  });
});
