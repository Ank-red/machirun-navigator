/** 道路グラフ構築・マルチモーダル経路探索・地物候補カタログ連携アダプタ */

import { geoToWorld } from "@ankred/toolkit-machirun/geo";
import {
  buildRoadGraphFromGeoJson,
  findRoute,
} from "@ankred/toolkit-machirun/routing";
import type {
  MapFeatureHit,
  MapLayerSource,
  RoadGraph,
  RouteEndpointOption,
  RoutePlan,
  RouteSnapMode,
  TravelMode,
  WorldCoordinateTransform,
  WorldPoint,
} from "@ankred/toolkit-machirun";
import type { RouteEndpointCatalog } from "./types.ts";

/** 自動車モード既定の平均移動速度（m/s = 約 36 km/h、所要時間概算用） */
export const DEFAULT_AVERAGE_SPEED_MPS = 10;

/** 現在地を出発地・目的地として指定する予約エンドポイント ID */
export const CURRENT_POSITION_ENDPOINT_ID = "__current_position__";

/** 移動モード別の表示仕様・既定速度レジストリ */
export const TRAVEL_MODE_SPECS: Record<
  TravelMode,
  {
    readonly mode: TravelMode;
    readonly label: string;
    readonly icon: string;
    readonly averageSpeedMps?: number;
  }
> = {
  driving: {
    mode: "driving",
    label: "自動車",
    icon: "directions_car",
    averageSpeedMps: DEFAULT_AVERAGE_SPEED_MPS,
  },
  transit: {
    mode: "transit",
    label: "交通機関",
    icon: "directions_bus",
  },
  walking: {
    mode: "walking",
    label: "徒歩",
    icon: "directions_walk",
  },
};

/** 移動モード切替順序 */
export const TRAVEL_MODE_ORDER: readonly TravelMode[] = [
  "driving",
  "transit",
  "walking",
];

/** マルチモーダル経路探索オプション */
export interface NavigatorRouteSearchOptions {
  /** 進行開始方位角（度、0〜360、省略可） */
  readonly startYawDeg?: number;
  /** 移動手段モード（既定 `"driving"`） */
  readonly mode?: TravelMode;
  /** 現在地ワールド座標（`"__current_position__"` 解決用） */
  readonly currentPosition?: WorldPoint | null;
  /** クラウド／手動追加された経路端点オプション一覧（`poi:...` 座標解決用） */
  readonly routeEndpoints?: readonly RouteEndpointOption[];
  /** 現在地がトンネル走行中かどうかの継続ヒント */
  readonly currentInTunnelHint?: boolean;
  /** `transit` モード時に渡す `bus-route` / `bus-stop` レイヤー一覧 */
  readonly transitLayers?: readonly MapLayerSource[];
  /** 公共交通レイヤー座標変換パラメータ */
  readonly coordinateTransform?: WorldCoordinateTransform;
}

/**
 * レイヤー群から道路グラフを構築する（`road` レイヤーが無い場合は `bus-route` を使用）
 */
export function buildNavigatorRoadGraph(
  layers: readonly MapLayerSource[],
  coordinateTransform: WorldCoordinateTransform,
): RoadGraph {
  const roadLayers = layers.filter((layer) => layer.entry.category === "road");
  const sourceLayers =
    roadLayers.length > 0
      ? roadLayers
      : layers.filter((layer) => layer.entry.category === "bus-route");

  if (sourceLayers.length === 0) {
    return { schemaVersion: 1, nodes: [], edges: [] };
  }

  return buildRoadGraphFromGeoJson(
    sourceLayers.map((layer) => ({
      layerId: layer.entry.id,
      collection: layer.collection,
    })),
    {
      coordinateTransform,
      snapToleranceM: 2.5,
      gradeSeparationM: 2.5,
    },
  );
}

/**
 * レイヤー群のポイント地物および代表端点から出発地／目的地候補一覧を作成する
 */
export function extractRouteEndpointCatalog(
  layers: readonly MapLayerSource[],
  coordinateTransform: WorldCoordinateTransform,
  maxEndpoints: number = 120,
): RouteEndpointCatalog {
  const options: Array<{
    id: string;
    label: string;
    category?: MapLayerSource["entry"]["category"];
  }> = [];
  const coordinates = new Map<string, WorldPoint>();

  for (const layer of layers) {
    for (const feature of layer.collection.features) {
      if (options.length >= maxEndpoints) break;
      const point = resolveFeatureRepresentativeWorldPoint(
        feature.geometry,
        coordinateTransform,
      );
      if (!point) continue;
      if (feature.geometry.type !== "Point") continue;

      const id = String(
        feature.id ?? `${layer.entry.id}:${options.length + 1}`,
      );
      const label =
        feature.properties.name?.trim() ||
        `${layer.entry.name} #${options.length + 1}`;
      if (coordinates.has(id)) continue;
      coordinates.set(id, point);
      options.push({ id, label, category: layer.entry.category });
    }
    if (options.length >= maxEndpoints) break;
  }

  return { options, coordinates };
}

/**
 * 選択された地物ヒットから経路端点用の代表ワールド座標を抽出する
 */
export function resolveHitWorldPoint(
  hit: MapFeatureHit,
  coordinateTransform: WorldCoordinateTransform,
): WorldPoint | null {
  return resolveFeatureRepresentativeWorldPoint(
    hit.feature.geometry,
    coordinateTransform,
  );
}

/**
 * レイヤー一覧から公共交通探索用（`bus-route` / `bus-stop`）レイヤーのみを抽出する
 */
export function selectTransitLayers(
  layers: readonly MapLayerSource[],
): MapLayerSource[] {
  return layers.filter(
    (layer) =>
      layer.entry.category === "bus-route" ||
      layer.entry.category === "bus-stop",
  );
}

/**
 * 経路候補カタログ・現在地予約 ID・道路ノード ID を用いてマルチモーダル最短経路を探索する
 *
 * @param graph 探索対象の道路グラフ
 * @param catalog 任意のエンドポイント座標カタログ
 * @param startId 出発地 ID（`"__current_position__"` 可）
 * @param goalId 目的地 ID（`"__current_position__"` 可）
 * @param optionsOrYawDeg 開始方位角（後方互換）または探索オプション
 * @returns 探索された経路計画（到達不能または入力不足時は `null`）
 */
export function findNavigatorRoute(
  graph: RoadGraph,
  catalog: RouteEndpointCatalog,
  startId: string,
  goalId: string,
  optionsOrYawDeg?: number | NavigatorRouteSearchOptions,
): RoutePlan | null {
  if (!startId || !goalId || startId === goalId) return null;
  if (graph.nodes.length === 0 || graph.edges.length === 0) return null;

  const opts: NavigatorRouteSearchOptions =
    typeof optionsOrYawDeg === "number"
      ? { startYawDeg: optionsOrYawDeg }
      : (optionsOrYawDeg ?? {});
  const mode: TravelMode = opts.mode ?? "driving";

  const startResolved = resolveEndpointTarget(
    startId,
    catalog,
    opts.routeEndpoints,
    opts.currentPosition,
  );
  const goalResolved = resolveEndpointTarget(
    goalId,
    catalog,
    opts.routeEndpoints,
    opts.currentPosition,
  );
  if (!startResolved || !goalResolved) return null;

  const modeSpec = TRAVEL_MODE_SPECS[mode];
  return findRoute(graph, startResolved.target, goalResolved.target, {
    mode,
    startSnapMode: startResolved.snapMode,
    goalSnapMode: goalResolved.snapMode,
    ...(startId === CURRENT_POSITION_ENDPOINT_ID &&
    opts.currentInTunnelHint !== undefined
      ? { currentInTunnelHint: opts.currentInTunnelHint }
      : {}),
    ...(opts.startYawDeg !== undefined
      ? { startYawDeg: opts.startYawDeg }
      : {}),
    ...(modeSpec.averageSpeedMps !== undefined
      ? { averageSpeedMps: modeSpec.averageSpeedMps }
      : {}),
    ...(mode === "transit" && opts.transitLayers
      ? { transitLayers: opts.transitLayers }
      : {}),
    ...(opts.coordinateTransform
      ? { coordinateTransform: opts.coordinateTransform }
      : {}),
  });
}

function resolveEndpointTarget(
  endpointId: string,
  catalog: RouteEndpointCatalog,
  routeEndpoints: readonly RouteEndpointOption[] | undefined,
  currentPosition: WorldPoint | null | undefined,
): { target: string | WorldPoint; snapMode: RouteSnapMode } | null {
  if (endpointId === CURRENT_POSITION_ENDPOINT_ID) {
    return currentPosition
      ? {
          target: {
            x: currentPosition.x,
            y: currentPosition.y,
            z: currentPosition.z,
          },
          snapMode: "3d-strict",
        }
      : null;
  }
  const catalogPoint = catalog.coordinates.get(endpointId);
  if (catalogPoint) {
    return { target: catalogPoint, snapMode: "2d-surface" };
  }
  const option = routeEndpoints?.find((item) => item.id === endpointId);
  if (option?.point) {
    return {
      target: { x: option.point.x, y: option.point.y, z: option.point.z },
      snapMode: option.is2D === false ? "3d-strict" : "2d-surface",
    };
  }
  if (option?.nodeId) {
    return { target: option.nodeId, snapMode: "2d-surface" };
  }
  return { target: endpointId, snapMode: "2d-surface" };
}

function resolveFeatureRepresentativeWorldPoint(
  geometry: MapFeatureHit["feature"]["geometry"],
  transform: WorldCoordinateTransform,
): WorldPoint | null {
  const pos =
    geometry.type === "Point"
      ? geometry.coordinates
      : geometry.type === "LineString"
        ? geometry.coordinates[Math.floor(geometry.coordinates.length / 2)]
        : geometry.coordinates[0]?.[0];
  if (!pos) return null;
  return geoToWorld(
    {
      lon: pos[0],
      lat: pos[1],
      ...(pos[2] !== undefined ? { alt: pos[2] } : {}),
    },
    transform,
  );
}
