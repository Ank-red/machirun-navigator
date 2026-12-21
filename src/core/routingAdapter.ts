/** 道路グラフ構築・経路探索・地物候補カタログ連携アダプタ */

import { geoToWorld } from "@ankred/toolkit-machirun/geo";
import {
  buildRoadGraphFromGeoJson,
  findRoute,
} from "@ankred/toolkit-machirun/routing";
import type {
  MapFeatureHit,
  MapLayerSource,
  RoadGraph,
  RoutePlan,
  WorldCoordinateTransform,
  WorldPoint,
} from "@ankred/toolkit-machirun";
import type { RouteEndpointCatalog } from "./types.ts";

/** 既定の平均移動速度（m/s = 約 36 km/h、所要時間概算用） */
export const DEFAULT_AVERAGE_SPEED_MPS = 10;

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
 * 経路候補カタログまたは道路ノード ID を使って最短経路を探索する
 */
export function findNavigatorRoute(
  graph: RoadGraph,
  catalog: RouteEndpointCatalog,
  startId: string,
  goalId: string,
  startYawDeg?: number,
): RoutePlan | null {
  if (!startId || !goalId || startId === goalId) return null;
  if (graph.nodes.length === 0 || graph.edges.length === 0) return null;

  const startTarget = catalog.coordinates.get(startId) ?? startId;
  const goalTarget = catalog.coordinates.get(goalId) ?? goalId;

  return findRoute(graph, startTarget, goalTarget, {
    ...(startYawDeg !== undefined ? { startYawDeg } : {}),
    averageSpeedMps: DEFAULT_AVERAGE_SPEED_MPS,
    // クラウド側 road_graph.json で立体交差は分離済みのため、坂道・高架接続を弾かないよう緩和
    maxElevationDiffM: 80,
  });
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
