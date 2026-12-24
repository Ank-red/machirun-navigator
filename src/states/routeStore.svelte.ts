/** マルチモーダル経路探索・ピン留め端点・進行評価・自動再探索のリアクティブ Store */

import { resolveFeatureRouteAnchor } from "@ankred/toolkit-machirun/cloud";
import { worldToGeo } from "@ankred/toolkit-machirun/geo";
import {
  AutoRerouteMonitor,
  evaluateRouteProgress,
} from "@ankred/toolkit-machirun/routing";
import type {
  GeoBounds,
  MapFeatureHit,
  PositionSnapshot,
  RoadGraph,
  RouteEndpointOption,
  RouteGuidanceStep,
  RoutePlan,
  RouteProgress,
  TravelMode,
  WorldCoordinateTransform,
} from "@ankred/toolkit-machirun";
import {
  buildPinnedEndpointId,
  CURRENT_POSITION_ENDPOINT_ID,
  findNavigatorRoute,
  selectTransitLayers,
  TRAVEL_MODE_ORDER,
} from "../core/routingAdapter.ts";
import { clampCenterToBounds } from "../core/mapViewport.ts";
import { mapStore } from "./mapStore.svelte.ts";
import type { LoadCloudMapOptions } from "./mapStore.svelte.ts";

/** ユーザー追加ピン留め端点（再読込時の再投影用に元ヒットを保持） */
interface PinnedRouteHit {
  readonly id: string;
  readonly hit: MapFeatureHit;
  readonly endpoint: RouteEndpointOption;
}

function buildRouteEndpointFromHit(
  hit: MapFeatureHit,
  roadGraph: RoadGraph,
  transform: WorldCoordinateTransform,
  existingEndpoints: readonly RouteEndpointOption[],
): {
  readonly endpoint: RouteEndpointOption;
  readonly pinned: boolean;
} | null {
  const anchor = resolveFeatureRouteAnchor(hit.feature, roadGraph, transform);
  if (!anchor) return null;

  const pinnedId = buildPinnedEndpointId(
    hit.layerId,
    hit.feature.id,
    anchor.point.x,
    anchor.point.z,
  );
  const rawName = hit.feature.properties.name;
  const label =
    typeof rawName === "string" && rawName.trim().length > 0
      ? rawName.trim()
      : "選択地点";

  const matchedExisting = existingEndpoints.find(
    (item) => item.id === pinnedId,
  );
  if (matchedExisting) {
    return { endpoint: matchedExisting, pinned: false };
  }

  return {
    endpoint: {
      id: pinnedId,
      label,
      ...(hit.feature.properties.category
        ? { category: hit.feature.properties.category }
        : {}),
      point: anchor.point,
      nodeId: anchor.nodeId,
      is2D: anchor.is2D,
    },
    pinned: true,
  };
}

function computeRouteGeoBounds(
  plan: RoutePlan,
  transform: WorldCoordinateTransform,
): GeoBounds | null {
  if (plan.points.length === 0) return null;
  let minLon = Number.POSITIVE_INFINITY;
  let maxLon = Number.NEGATIVE_INFINITY;
  let minLat = Number.POSITIVE_INFINITY;
  let maxLat = Number.NEGATIVE_INFINITY;
  for (const pt of plan.points) {
    const geo = worldToGeo(pt, transform);
    if (!Number.isFinite(geo.lon) || !Number.isFinite(geo.lat)) continue;
    if (geo.lon < minLon) minLon = geo.lon;
    if (geo.lon > maxLon) maxLon = geo.lon;
    if (geo.lat < minLat) minLat = geo.lat;
    if (geo.lat > maxLat) maxLat = geo.lat;
  }
  if (!Number.isFinite(minLon) || !Number.isFinite(minLat)) return null;
  return { minLon, minLat, maxLon, maxLat };
}

/** 経路候補・現在地・探索・進行評価・再探索を一元管理する Store */
export class RouteStore {
  bundleEndpoints = $state.raw<ReadonlyArray<RouteEndpointOption>>([]);
  pinnedHits = $state.raw<ReadonlyArray<PinnedRouteHit>>([]);
  travelMode = $state<TravelMode>("driving");
  startId = $state("");
  goalId = $state("");
  plan = $state.raw<RoutePlan | null>(null);
  progress = $state.raw<RouteProgress | null>(null);
  currentPosition = $state.raw<PositionSnapshot | null>(null);
  rerouteNotice = $state("");

  /** 地図バンドル候補とユーザー追加ピン留め候補を合成した端点一覧 */
  readonly endpoints = $derived.by<readonly RouteEndpointOption[]>(() => {
    if (this.pinnedHits.length === 0) return this.bundleEndpoints;
    const pinnedEndpoints = this.pinnedHits.map((entry) => entry.endpoint);
    return [...pinnedEndpoints, ...this.bundleEndpoints];
  });

  /** ユーザーが出発地を現在地以外に固定しているか */
  readonly startPinnedByUser = $derived(
    Boolean(this.startId && this.startId !== CURRENT_POSITION_ENDPOINT_ID),
  );

  /** 現在の目的地の表示ラベル */
  readonly destinationLabel = $derived.by(() => {
    if (!this.goalId) return "";
    if (this.goalId === CURRENT_POSITION_ENDPOINT_ID) return "現在地";
    return (
      this.endpoints.find((item) => item.id === this.goalId)?.label ?? "目的地"
    );
  });

  #rerouteMonitor = new AutoRerouteMonitor();

  /** 地図読込・再読込後にバンドル候補を更新し、ピン留め地点を新グラフへ再投影する */
  reconcileAfterMapLoad(
    nextBundleEndpoints: readonly RouteEndpointOption[],
    roadGraph: RoadGraph,
    transform: WorldCoordinateTransform,
    isReload: boolean,
  ): void {
    this.bundleEndpoints = [...nextBundleEndpoints];

    if (!isReload) {
      this.pinnedHits = [];
      this.startId =
        this.currentPosition && !this.startPinnedByUser
          ? CURRENT_POSITION_ENDPOINT_ID
          : "";
      this.goalId = "";
      this.plan = null;
      this.progress = null;
      this.rerouteNotice = "";
      this.#rerouteMonitor.reset();
      return;
    }

    // 再読込時はユーザー追加地点を新しい道路グラフ・座標変換へ再投影して保持する
    const reprojected: PinnedRouteHit[] = [];
    for (const item of this.pinnedHits) {
      const anchor = resolveFeatureRouteAnchor(
        item.hit.feature,
        roadGraph,
        transform,
      );
      if (!anchor) continue;
      reprojected.push({
        id: item.id,
        hit: item.hit,
        endpoint: {
          ...item.endpoint,
          point: anchor.point,
          nodeId: anchor.nodeId,
          is2D: anchor.is2D,
        },
      });
    }
    this.pinnedHits = reprojected;
  }

  /** 移動手段モードを切り替え、起終点が揃っている場合は即座に再探索する */
  setTravelMode(mode: TravelMode): void {
    if (this.travelMode === mode) return;
    this.travelMode = mode;
    if (this.startId && this.goalId) {
      this.search(this.startId, this.goalId);
    }
  }

  /** 移動手段モードを循環切替する（VR オーバーレイ操作用） */
  cycleTravelMode(): void {
    const idx = TRAVEL_MODE_ORDER.indexOf(this.travelMode);
    const nextMode =
      TRAVEL_MODE_ORDER[(idx + 1) % TRAVEL_MODE_ORDER.length] ?? "driving";
    this.setTravelMode(nextMode);
  }

  /** 選択中地物の道路投影アンカーを出発地または目的地へ設定する */
  assignFromHit(hit: MapFeatureHit, role: "start" | "goal"): boolean {
    const built = buildRouteEndpointFromHit(
      hit,
      mapStore.roadGraph,
      mapStore.coordinateTransform,
      this.endpoints,
    );
    if (!built) {
      mapStore.noticeMessage =
        "この地点の近くに案内できる道路が見つかりませんでした。";
      return false;
    }

    if (built.pinned) {
      const filtered = this.pinnedHits.filter(
        (item) => item.id !== built.endpoint.id,
      );
      this.pinnedHits = [
        { id: built.endpoint.id, hit, endpoint: built.endpoint },
        ...filtered,
      ];
    }

    mapStore.noticeMessage = "";
    if (role === "start") {
      this.startId = built.endpoint.id;
    } else {
      this.goalId = built.endpoint.id;
      if (this.currentPosition && !this.startPinnedByUser) {
        this.startId = CURRENT_POSITION_ENDPOINT_ID;
      }
    }

    if (this.startId && this.goalId) {
      this.search(this.startId, this.goalId);
    }
    return true;
  }

  /**
   * 経路を探索して結果を反映する
   *
   * - 自動再探索失敗時は既存プランを消去せず通知のみ行う
   * - 新規プラン適用時は進捗を `null` へ戻してから現在地で再評価する
   * - `startYawDeg` は現在地が出発点のときのみ渡す
   */
  search(
    startId: string,
    goalId: string,
    options: { readonly isAutoReroute?: boolean } = {},
  ): void {
    const isAutoReroute = options.isAutoReroute === true;

    if (startId && goalId && startId === goalId) {
      if (isAutoReroute) {
        this.rerouteNotice = "自動再検索をスキップしました。";
        return;
      }
      this.plan = null;
      this.progress = null;
      mapStore.noticeMessage = "出発地と目的地には別の地点を選択してください。";
      return;
    }

    const isStartCurrent = startId === CURRENT_POSITION_ENDPOINT_ID;
    const transitLayers =
      this.travelMode === "transit"
        ? selectTransitLayers(mapStore.layers)
        : undefined;

    const nextPlan = findNavigatorRoute(mapStore.roadGraph, startId, goalId, {
      mode: this.travelMode,
      routeEndpoints: this.endpoints,
      allowTransitWalkFallback: false,
      ...(isStartCurrent && this.progress?.isTunnel !== undefined
        ? { currentInTunnelHint: this.progress.isTunnel }
        : {}),
      ...(isStartCurrent && this.currentPosition?.yawDeg !== undefined
        ? { startYawDeg: this.currentPosition.yawDeg }
        : {}),
      currentPosition: this.currentPosition
        ? {
            x: this.currentPosition.x,
            y: this.currentPosition.y,
            z: this.currentPosition.z,
          }
        : null,
      ...(transitLayers ? { transitLayers } : {}),
      coordinateTransform: mapStore.coordinateTransform,
    });

    if (!nextPlan) {
      if (isAutoReroute) {
        // 自動再探索失敗時は既存プラン・進捗を保持し通知のみ行う
        this.rerouteNotice =
          "自動再検索に失敗しました。現在の経路を維持しています。";
        return;
      }
      this.plan = null;
      this.progress = null;
      mapStore.noticeMessage =
        mapStore.roadGraph.edges.length === 0
          ? "経路案内用の道路データが読み込まれていません。"
          : this.travelMode === "transit"
            ? "指定された 2 地点間の交通機関経路が見つかりませんでした。徒歩または自動車をお試しください。"
            : "指定された 2 地点間の経路が見つかりませんでした。";
      return;
    }

    this.plan = nextPlan;
    this.progress = null;
    mapStore.noticeMessage = "";
    this.rerouteNotice = isAutoReroute
      ? "ルートから外れたため再検索しました。"
      : "";

    if (!isAutoReroute) {
      this.#rerouteMonitor.reset();
      const fitBounds = computeRouteGeoBounds(
        nextPlan,
        mapStore.coordinateTransform,
      );
      if (fitBounds) {
        mapStore.followPosition = false;
        mapStore.fitCameraToBounds(fitBounds, -0.3);
      }
    }

    this.#updateProgress(false);
  }

  /** 経路をクリアする */
  clear(): void {
    this.plan = null;
    this.progress = null;
    this.goalId = "";
    this.rerouteNotice = "";
    this.#rerouteMonitor.reset();
  }

  /** 案内ステップ位置へ地図中心を移動する */
  focusStep(step: RouteGuidanceStep): void {
    mapStore.followPosition = false;
    const geo = worldToGeo(step.point, mapStore.coordinateTransform);
    mapStore.center = clampCenterToBounds(
      { lon: geo.lon, lat: geo.lat },
      mapStore.maxBounds,
    );
    mapStore.zoom = Math.max(mapStore.zoom, 16);
  }

  /** 現在地スナップショットを更新し、既定出発地割当・進行評価・自動再探索を実行する */
  applyCurrentPositionSnapshot(snapshot: PositionSnapshot | null): void {
    this.currentPosition = snapshot;
    if (snapshot && !this.startPinnedByUser) {
      this.startId = CURRENT_POSITION_ENDPOINT_ID;
    }
    this.#updateProgress(true);
  }

  #updateProgress(allowAutoReroute: boolean): void {
    if (!this.plan || !this.currentPosition) {
      this.#rerouteMonitor.reset();
      this.progress = null;
      return;
    }

    const nextProgress = evaluateRouteProgress(
      {
        x: this.currentPosition.x,
        y: this.currentPosition.y,
        z: this.currentPosition.z,
      },
      this.plan,
      this.progress ? { previousProgress: this.progress } : undefined,
    );
    this.progress = nextProgress;

    const shouldReroute =
      allowAutoReroute &&
      this.#rerouteMonitor.evaluate(
        nextProgress,
        this.currentPosition.timestampMs,
        Boolean(this.goalId),
      ) &&
      CURRENT_POSITION_ENDPOINT_ID !== this.goalId;

    if (shouldReroute) {
      this.search(CURRENT_POSITION_ENDPOINT_ID, this.goalId, {
        isAutoReroute: true,
      });
    }
  }
}

export const routeStore = new RouteStore();

/** 地図読込と経路候補・ピン留め地点の再投影をアトミックに連携実行する */
export async function loadNavigatorMap(
  options: Omit<LoadCloudMapOptions, "activeCategoryChipId"> & {
    readonly activeCategoryChipId?: LoadCloudMapOptions["activeCategoryChipId"];
  } = {},
): Promise<boolean> {
  const outcome = await mapStore.loadCloudMap(options);
  if (!outcome) return false;
  routeStore.reconcileAfterMapLoad(
    outcome.bundle.routeEndpoints,
    mapStore.roadGraph,
    mapStore.coordinateTransform,
    outcome.isReload,
  );
  return true;
}
