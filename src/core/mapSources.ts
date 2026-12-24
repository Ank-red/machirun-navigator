/** 町林市の実測量基準定数・座標変換・地理／ワールド境界変換モジュール */

import { geoToWorld, worldToGeo } from "@ankred/toolkit-machirun/geo";
import type {
  GeoBounds,
  WorldBounds2D,
  WorldCoordinateTransform,
} from "@ankred/toolkit-machirun";

/** 既定の地理境界（町林市の実ワールド測量範囲 3000m×3000m） */
export const DEFAULT_GEO_BOUNDS: GeoBounds = {
  minLon: 135.97172718,
  minLat: 35.97800898,
  maxLon: 136.00500237,
  maxLat: 36.00504934,
};

/** 町林市実ワールド測量基準の経度 1 度あたり距離（メートル/度） */
export const DEFAULT_METERS_PER_DEGREE_LON = 90_157.2757;

/** 町林市実ワールド測量基準の緯度 1 度あたり距離（メートル/度） */
export const DEFAULT_METERS_PER_DEGREE_LAT = 110_945.2622;

/** 町林市実ワールドの測量中心座標（メートル、`DEFAULT_GEO_BOUNDS` に対応） */
export const DEFAULT_WORLD_CENTER = Object.freeze({
  x: -1049.0,
  z: -939.8,
});

/** マニフェストに `coordinateTransform` が無い場合、地理境界中心から簡易変換を生成する */
export function createFallbackCoordinateTransform(
  bounds: GeoBounds,
): WorldCoordinateTransform {
  const centerLon = (bounds.minLon + bounds.maxLon) * 0.5;
  const centerLat = (bounds.minLat + bounds.maxLat) * 0.5;
  return {
    originX: 0,
    originZ: 0,
    originLon: centerLon,
    originLat: centerLat,
    metersPerDegreeLon: DEFAULT_METERS_PER_DEGREE_LON,
    metersPerDegreeLat: DEFAULT_METERS_PER_DEGREE_LAT,
  };
}

/** 地理境界 `GeoBounds` をワールド平面境界 `WorldBounds2D` へ変換する */
export function geoBoundsToWorldBounds(
  bounds: GeoBounds,
  transform: WorldCoordinateTransform,
): WorldBounds2D {
  const sw = geoToWorld({ lon: bounds.minLon, lat: bounds.minLat }, transform);
  const ne = geoToWorld({ lon: bounds.maxLon, lat: bounds.maxLat }, transform);
  const nw = geoToWorld({ lon: bounds.minLon, lat: bounds.maxLat }, transform);
  const se = geoToWorld({ lon: bounds.maxLon, lat: bounds.minLat }, transform);
  return {
    minX: Math.min(sw.x, ne.x, nw.x, se.x),
    maxX: Math.max(sw.x, ne.x, nw.x, se.x),
    minZ: Math.min(sw.z, ne.z, nw.z, se.z),
    maxZ: Math.max(sw.z, ne.z, nw.z, se.z),
  };
}

/** ワールド平面境界 `WorldBounds2D` を地理境界 `GeoBounds` へ変換する */
export function worldBoundsToGeoBounds(
  worldBounds: WorldBounds2D,
  transform: WorldCoordinateTransform,
): GeoBounds {
  const corners = [
    worldToGeo({ x: worldBounds.minX, y: 0, z: worldBounds.minZ }, transform),
    worldToGeo({ x: worldBounds.maxX, y: 0, z: worldBounds.maxZ }, transform),
    worldToGeo({ x: worldBounds.minX, y: 0, z: worldBounds.maxZ }, transform),
    worldToGeo({ x: worldBounds.maxX, y: 0, z: worldBounds.minZ }, transform),
  ];
  let minLon = Number.POSITIVE_INFINITY;
  let maxLon = Number.NEGATIVE_INFINITY;
  let minLat = Number.POSITIVE_INFINITY;
  let maxLat = Number.NEGATIVE_INFINITY;
  for (const pt of corners) {
    if (pt.lon < minLon) minLon = pt.lon;
    if (pt.lon > maxLon) maxLon = pt.lon;
    if (pt.lat < minLat) minLat = pt.lat;
    if (pt.lat > maxLat) maxLat = pt.lat;
  }
  return { minLon, minLat, maxLon, maxLat };
}

/** 地理境界に収まる初期ズームレベルを簡易算出する */
export function estimateZoomForBounds(
  bounds: GeoBounds,
  widthPx: number = 960,
  heightPx: number = 640,
): number {
  const lonSpan = Math.max(0.0005, bounds.maxLon - bounds.minLon);
  const latSpan = Math.max(0.0005, bounds.maxLat - bounds.minLat);
  const zoomLon = Math.log2((widthPx * 360) / (lonSpan * 256 * 1.2));
  const zoomLat = Math.log2((heightPx * 180) / (latSpan * 256 * 1.2));
  const z = Math.min(zoomLon, zoomLat);
  return Math.max(2, Math.min(18, Math.round(z * 10) / 10));
}
