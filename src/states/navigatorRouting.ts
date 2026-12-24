/** ナビゲーターの経路端点解決・経路探索・進行状況評価・境界変換補助 */

import { resolveFeatureRouteAnchor } from "@ankred/toolkit-machirun/cloud";
import { geoToWorld, worldToGeo } from "@ankred/toolkit-machirun/geo";
import { evaluateRouteProgress } from "@ankred/toolkit-machirun/routing";
import type {
  GeoBounds,
  MapFeatureHit,
  MapLayerSource,
  PositionSnapshot,
  RoadGraph,
  RouteEndpointOption,
  RoutePlan,
  RouteProgress,
  TravelMode,
  WorldBounds3D,
  WorldCoordinateTransform,
} from "@ankred/toolkit-machirun";
import type { AutoRerouteMonitor } from "../core/navigationMonitor.ts";
import {
  CURRENT_POSITION_ENDPOINT_ID,
  findNavigatorRoute,
  selectTransitLayers,
} from "../core/routingAdapter.ts";
import type { RouteEndpointCatalog } from "../core/types.ts";

const EMPTY_ENDPOINT_CATALOG: RouteEndpointCatalog = {
  options: [],
  coordinates: new Map(),
};

const TELEMETRY_BOUNDS_MARGIN_M = 50;
const TELEMETRY_MIN_Y_M = -60;
const TELEMETRY_MAX_Y_M = 450;

/** 地理境界と座標変換からテレメトリ越境防止用の 3D ワールド境界を算出する */
export function buildTelemetryValidBounds(
  geoBounds: GeoBounds,
  transform: WorldCoordinateTransform,
): WorldBounds3D {
  const sw = geoToWorld(
    { lon: geoBounds.minLon, lat: geoBounds.minLat },
    transform,
  );
  const ne = geoToWorld(
    { lon: geoBounds.maxLon, lat: geoBounds.maxLat },
    transform,
  );
  return {
    minX: Math.min(sw.x, ne.x) - TELEMETRY_BOUNDS_MARGIN_M,
    maxX: Math.max(sw.x, ne.x) + TELEMETRY_BOUNDS_MARGIN_M,
    minZ: Math.min(sw.z, ne.z) - TELEMETRY_BOUNDS_MARGIN_M,
    maxZ: Math.max(sw.z, ne.z) + TELEMETRY_BOUNDS_MARGIN_M,
    minY: TELEMETRY_MIN_Y_M,
    maxY: TELEMETRY_MAX_Y_M,
  };
}

/** 地物ヒットから道路エッジ投影アンカー付きエンドポイント候補を解決する */
export function resolveEndpointOptionFromHit(
  hit: MapFeatureHit,
  roadGraph: RoadGraph,
  transform: WorldCoordinateTransform,
  existingEndpoints: readonly RouteEndpointOption[],
): RouteEndpointOption | null {
  const anchor = resolveFeatureRouteAnchor(hit.feature, roadGraph, transform);
  if (!anchor) return null;

  const featureId =
    hit.feature.id !== undefined && String(hit.feature.id).trim().length > 0
      ? String(hit.feature.id).trim()
      : `${hit.layerId}:${anchor.point.x.toFixed(1)}:${anchor.point.z.toFixed(1)}`;
  const rawName = hit.feature.properties.name;
  const label =
    typeof rawName === "string" && rawName.trim().length > 0
      ? rawName.trim()
      : "選択地点";

  const matchedExisting = existingEndpoints.find(
    (item) =>
      item.id === featureId ||
      (item.label === label &&
        item.point !== undefined &&
        Math.hypot(
          item.point.x - anchor.point.x,
          item.point.z - anchor.point.z,
        ) <= 2.0),
  );
  if (matchedExisting) return matchedExisting;

  return {
    id: `hit:${featureId}`,
    label,
    ...(hit.feature.properties.category
      ? { category: hit.feature.properties.category }
      : {}),
    point: anchor.point,
    nodeId: anchor.nodeId,
    is2D: anchor.is2D,
  };
}

/** 現在の状態一式を用いて経路を探索する */
export function searchNavigatorRoutePlan(params: {
  readonly roadGraph: RoadGraph;
  readonly routeEndpoints: readonly RouteEndpointOption[];
  readonly layers: readonly MapLayerSource[];
  readonly travelMode: TravelMode;
  readonly transform: WorldCoordinateTransform;
  readonly currentPosition: PositionSnapshot | null;
  readonly currentInTunnelHint: boolean | undefined;
  readonly startId: string;
  readonly goalId: string;
}): RoutePlan | null {
  const transitLayers =
    params.travelMode === "transit"
      ? selectTransitLayers(params.layers)
      : undefined;
  return findNavigatorRoute(
    params.roadGraph,
    EMPTY_ENDPOINT_CATALOG,
    params.startId,
    params.goalId,
    {
      mode: params.travelMode,
      routeEndpoints: params.routeEndpoints,
      ...(params.currentInTunnelHint !== undefined
        ? { currentInTunnelHint: params.currentInTunnelHint }
        : {}),
      ...(params.currentPosition?.yawDeg !== undefined
        ? { startYawDeg: params.currentPosition.yawDeg }
        : {}),
      currentPosition: params.currentPosition
        ? {
            x: params.currentPosition.x,
            y: params.currentPosition.y,
            z: params.currentPosition.z,
          }
        : null,
      ...(transitLayers ? { transitLayers } : {}),
      coordinateTransform: params.transform,
    },
  );
}

/** 経路ポリラインを囲む地理境界矩形を返す */
export function computeRouteGeoBounds(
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

/** 現在地から進行状況を評価し、必要なら自動再探索をトリガすべきか返す */
export function evaluateNavigatorProgress(params: {
  readonly plan: RoutePlan | null;
  readonly position: PositionSnapshot | null;
  readonly previousProgress: RouteProgress | null;
  readonly rerouteMonitor: AutoRerouteMonitor;
  readonly routeGoalId: string;
  readonly allowAutoReroute: boolean;
}): { progress: RouteProgress | null; shouldReroute: boolean } {
  if (!params.plan || !params.position) {
    params.rerouteMonitor.reset();
    return { progress: null, shouldReroute: false };
  }
  const progress = evaluateRouteProgress(
    {
      x: params.position.x,
      y: params.position.y,
      z: params.position.z,
    },
    params.plan,
    params.previousProgress?.isTunnel !== undefined
      ? { isTunnel: params.previousProgress.isTunnel }
      : undefined,
  );
  const shouldReroute =
    params.allowAutoReroute &&
    params.rerouteMonitor.evaluate(
      progress,
      params.position.timestampMs,
      Boolean(params.routeGoalId),
    ) &&
    CURRENT_POSITION_ENDPOINT_ID !== params.routeGoalId;
  return { progress, shouldReroute };
}

/** 選択地物ヒットから起終点を決定し、必要なら候補一覧へ追加して返す */
export function resolveAssignedRouteState(params: {
  readonly hit: MapFeatureHit;
  readonly role: "start" | "goal";
  readonly roadGraph: RoadGraph;
  readonly transform: WorldCoordinateTransform;
  readonly endpoints: readonly RouteEndpointOption[];
  readonly currentStartId: string;
  readonly currentGoalId: string;
  readonly startPinnedByUser: boolean;
  readonly hasCurrentPosition: boolean;
}): {
  readonly ok: boolean;
  readonly nextEndpoints: readonly RouteEndpointOption[];
  readonly nextStartId: string;
  readonly nextGoalId: string;
  readonly nextStartPinned: boolean;
  readonly noticeMessage: string;
} {
  const endpoint = resolveEndpointOptionFromHit(
    params.hit,
    params.roadGraph,
    params.transform,
    params.endpoints,
  );
  if (!endpoint) {
    return {
      ok: false,
      nextEndpoints: params.endpoints,
      nextStartId: params.currentStartId,
      nextGoalId: params.currentGoalId,
      nextStartPinned: params.startPinnedByUser,
      noticeMessage: "この地点の近くに案内できる道路が見つかりませんでした。",
    };
  }
  const nextEndpoints = params.endpoints.some((item) => item.id === endpoint.id)
    ? params.endpoints
    : [endpoint, ...params.endpoints];
  let nextStartId = params.currentStartId;
  let nextGoalId = params.currentGoalId;
  let nextStartPinned = params.startPinnedByUser;
  if (params.role === "start") {
    nextStartId = endpoint.id;
    nextStartPinned = true;
  } else {
    nextGoalId = endpoint.id;
    if (params.hasCurrentPosition && !nextStartPinned) {
      nextStartId = CURRENT_POSITION_ENDPOINT_ID;
    }
  }
  return {
    ok: true,
    nextEndpoints,
    nextStartId,
    nextGoalId,
    nextStartPinned,
    noticeMessage: "",
  };
}

/** 経路探索結果から状態更新ペイロードを組み立てる */
export function computeRouteSearchOutcome(params: {
  readonly roadGraph: RoadGraph;
  readonly routeEndpoints: readonly RouteEndpointOption[];
  readonly layers: readonly MapLayerSource[];
  readonly travelMode: TravelMode;
  readonly transform: WorldCoordinateTransform;
  readonly currentPosition: PositionSnapshot | null;
  readonly currentInTunnelHint: boolean | undefined;
  readonly startId: string;
  readonly goalId: string;
  readonly isAutoReroute: boolean;
}):
  | { readonly ok: false; readonly noticeMessage: string }
  | {
      readonly ok: true;
      readonly plan: RoutePlan;
      readonly rerouteNotice: string;
      readonly fitBounds: GeoBounds | null;
    } {
  if (params.startId && params.goalId && params.startId === params.goalId) {
    return {
      ok: false,
      noticeMessage: "出発地と目的地には別の地点を選択してください。",
    };
  }
  const plan = searchNavigatorRoutePlan(params);
  if (!plan) {
    return {
      ok: false,
      noticeMessage:
        params.roadGraph.edges.length === 0
          ? "経路案内用の道路データが読み込まれていません。"
          : "指定された 2 地点間の経路が見つかりませんでした。",
    };
  }
  return {
    ok: true,
    plan,
    rerouteNotice: params.isAutoReroute
      ? "ルートから外れたため再検索しました。"
      : "",
    fitBounds: params.isAutoReroute
      ? null
      : computeRouteGeoBounds(plan, params.transform),
  };
}
