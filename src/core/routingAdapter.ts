/** マルチモーダル経路探索アダプタ（幹線優先・交通機関徒歩フォールバック制御） */

import { findRoute } from "@ankred/toolkit-machirun/routing";
import type {
  MapLayerSource,
  RoadGraph,
  RouteEndpointOption,
  RoutePlan,
  RouteSnapMode,
  TravelMode,
  WorldCoordinateTransform,
  WorldPoint,
} from "@ankred/toolkit-machirun";

/** 現在地を出発地・目的地として指定する予約エンドポイント ID */
export const CURRENT_POSITION_ENDPOINT_ID = "__current_position__";

/** 移動モード別の表示仕様レジストリ（自動車の速度はグラフ既定の幹線 12.5m/s・一般道 10m/s を利用） */
export const TRAVEL_MODE_SPECS: Record<
  TravelMode,
  {
    readonly mode: TravelMode;
    readonly label: string;
    readonly icon: string;
  }
> = {
  driving: {
    mode: "driving",
    label: "自動車",
    icon: "directions_car",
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
  /** 進行開始方位角（度、0〜360、現在地出発時のみ適用） */
  readonly startYawDeg?: number;
  /** 移動手段モード（既定 `"driving"`） */
  readonly mode?: TravelMode;
  /** 現在地ワールド座標（`"__current_position__"` 解決用） */
  readonly currentPosition?: WorldPoint | null;
  /** クラウド／ピン留め済みの経路端点オプション一覧 */
  readonly routeEndpoints?: readonly RouteEndpointOption[];
  /** 現在地がトンネル走行中かどうかの継続ヒント */
  readonly currentInTunnelHint?: boolean;
  /** `transit` モード時に渡す `bus-route` / `bus-stop` レイヤー一覧 */
  readonly transitLayers?: readonly MapLayerSource[];
  /** `transit` モードで公共交通経路不在時に徒歩へフォールバックするか（既定 `false`） */
  readonly allowTransitWalkFallback?: boolean;
  /** 公共交通レイヤー座標変換パラメータ */
  readonly coordinateTransform?: WorldCoordinateTransform;
}

/** 地物ヒットからレイヤー衝突しない安定端点 ID を生成する */
export function buildPinnedEndpointId(
  layerId: string,
  featureId: string | number | undefined,
  fallbackX: number,
  fallbackZ: number,
): string {
  const rawId =
    featureId !== undefined && String(featureId).trim().length > 0
      ? String(featureId).trim()
      : `${fallbackX.toFixed(1)}:${fallbackZ.toFixed(1)}`;
  return `hit:${layerId}:${rawId}`;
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
 * 経路端点オプション・現在地予約 ID・道路ノード ID を用いてマルチモーダル最短経路を探索する
 */
export function findNavigatorRoute(
  graph: RoadGraph,
  startId: string,
  goalId: string,
  options: NavigatorRouteSearchOptions = {},
): RoutePlan | null {
  if (!startId || !goalId || startId === goalId) return null;
  if (graph.nodes.length === 0 || graph.edges.length === 0) return null;

  const mode: TravelMode = options.mode ?? "driving";
  const isStartCurrent = startId === CURRENT_POSITION_ENDPOINT_ID;

  const startResolved = resolveEndpointTarget(
    startId,
    options.routeEndpoints,
    options.currentPosition,
  );
  const goalResolved = resolveEndpointTarget(
    goalId,
    options.routeEndpoints,
    options.currentPosition,
  );
  if (!startResolved || !goalResolved) return null;

  return findRoute(graph, startResolved.target, goalResolved.target, {
    mode,
    startSnapMode: startResolved.snapMode,
    goalSnapMode: goalResolved.snapMode,
    ...(isStartCurrent && options.currentInTunnelHint !== undefined
      ? { currentInTunnelHint: options.currentInTunnelHint }
      : {}),
    ...(isStartCurrent && options.startYawDeg !== undefined
      ? { startYawDeg: options.startYawDeg }
      : {}),
    ...(mode === "transit"
      ? {
          allowTransitWalkFallback: options.allowTransitWalkFallback ?? false,
          ...(options.transitLayers
            ? { transitLayers: options.transitLayers }
            : {}),
        }
      : {}),
    ...(options.coordinateTransform
      ? { coordinateTransform: options.coordinateTransform }
      : {}),
  });
}

function resolveEndpointTarget(
  endpointId: string,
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
