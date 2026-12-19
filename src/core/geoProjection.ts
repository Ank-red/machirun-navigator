/** CRS84 経緯度とキャンバス座標の相互変換・境界計算・ズーム/パン・ヒットテスト */

import type { GeoBounds, LngLat, MapFeature, MapLayer } from "./types.ts";

/** キャンバス上の 2D 座標 */
export interface ScreenPoint {
  x: number;
  y: number;
}

/** マップ表示カメラ状態（中心経緯度と緯度1度あたりピクセル尺度） */
export interface MapCamera {
  centerLon: number;
  centerLat: number;
  /** 経度1度あたりのピクセル数（緯度方向は cos(centerLat) で補正） */
  pixelsPerLonDeg: number;
}

const DEFAULT_BOUNDS: GeoBounds = {
  minLon: 135.97,
  maxLon: 136.01,
  minLat: 35.99,
  maxLat: 36.01,
};

function extendBounds(bounds: GeoBounds, coord: LngLat): void {
  const [lon, lat] = coord;
  if (lon < bounds.minLon) bounds.minLon = lon;
  if (lon > bounds.maxLon) bounds.maxLon = lon;
  if (lat < bounds.minLat) bounds.minLat = lat;
  if (lat > bounds.maxLat) bounds.maxLat = lat;
}

/**
 * 地物の全座標を走査してコールバックへ渡す
 */
export function forEachFeatureCoord(
  feature: MapFeature,
  cb: (coord: LngLat) => void,
): void {
  const g = feature.geometry;
  if (g.type === "Point") {
    cb(g.coordinates);
  } else if (g.type === "LineString") {
    for (const c of g.coordinates) cb(c);
  } else {
    for (const ring of g.coordinates) {
      for (const c of ring) cb(c);
    }
  }
}

/**
 * 指定レイヤー群を包含するバウンディングボックスを算出する
 */
export function computeLayersBounds(layers: readonly MapLayer[]): GeoBounds {
  let hasPoint = false;
  const bounds: GeoBounds = {
    minLon: Infinity,
    maxLon: -Infinity,
    minLat: Infinity,
    maxLat: -Infinity,
  };
  for (const layer of layers) {
    for (const feature of layer.features) {
      forEachFeatureCoord(feature, (coord) => {
        hasPoint = true;
        extendBounds(bounds, coord);
      });
    }
  }
  return hasPoint ? bounds : { ...DEFAULT_BOUNDS };
}

/**
 * バウンディングボックスが画面内に収まるカメラ状態を算出する
 */
export function fitBoundsToCamera(
  bounds: GeoBounds,
  width: number,
  height: number,
  paddingPx = 40,
): MapCamera {
  const safeW = Math.max(120, width - paddingPx * 2);
  const safeH = Math.max(120, height - paddingPx * 2);
  const centerLon = (bounds.minLon + bounds.maxLon) / 2;
  const centerLat = (bounds.minLat + bounds.maxLat) / 2;
  const cosLat = Math.max(0.1, Math.cos((centerLat * Math.PI) / 180));

  const spanLon = Math.max(0.002, bounds.maxLon - bounds.minLon);
  const spanLat = Math.max(0.002, bounds.maxLat - bounds.minLat);

  const scaleX = safeW / spanLon;
  const scaleY = (safeH / spanLat) * cosLat;
  const pixelsPerLonDeg = Math.max(500, Math.min(scaleX, scaleY));

  return { centerLon, centerLat, pixelsPerLonDeg };
}

/**
 * 経緯度からキャンバス平面座標へ投影する
 */
export function projectToScreen(
  coord: LngLat,
  camera: MapCamera,
  width: number,
  height: number,
): ScreenPoint {
  const cosLat = Math.max(0.1, Math.cos((camera.centerLat * Math.PI) / 180));
  const x = width / 2 + (coord[0] - camera.centerLon) * camera.pixelsPerLonDeg;
  const y =
    height / 2 -
    ((coord[1] - camera.centerLat) * camera.pixelsPerLonDeg) / cosLat;
  return { x, y };
}

/**
 * キャンバス平面座標から経緯度へ逆投影する
 */
export function unprojectFromScreen(
  point: ScreenPoint,
  camera: MapCamera,
  width: number,
  height: number,
): LngLat {
  const cosLat = Math.max(0.1, Math.cos((camera.centerLat * Math.PI) / 180));
  const lon = camera.centerLon + (point.x - width / 2) / camera.pixelsPerLonDeg;
  const lat =
    camera.centerLat -
    ((point.y - height / 2) * cosLat) / camera.pixelsPerLonDeg;
  return [lon, lat];
}

/**
 * 画面上の指定ピクセルを基準にズームする
 */
export function zoomCameraAt(
  camera: MapCamera,
  anchor: ScreenPoint,
  factor: number,
  width: number,
  height: number,
): MapCamera {
  const before = unprojectFromScreen(anchor, camera, width, height);
  const nextScale = Math.max(
    400,
    Math.min(1_200_000, camera.pixelsPerLonDeg * factor),
  );
  const cosLat = Math.max(0.1, Math.cos((camera.centerLat * Math.PI) / 180));
  const nextCenterLon = before[0] - (anchor.x - width / 2) / nextScale;
  const nextCenterLat =
    before[1] + ((anchor.y - height / 2) * cosLat) / nextScale;
  return {
    centerLon: nextCenterLon,
    centerLat: nextCenterLat,
    pixelsPerLonDeg: nextScale,
  };
}

/**
 * 画面ピクセル移動量でカメラをパンする
 */
export function panCameraBy(
  camera: MapCamera,
  dx: number,
  dy: number,
): MapCamera {
  const cosLat = Math.max(0.1, Math.cos((camera.centerLat * Math.PI) / 180));
  return {
    centerLon: camera.centerLon - dx / camera.pixelsPerLonDeg,
    centerLat: camera.centerLat + (dy * cosLat) / camera.pixelsPerLonDeg,
    pixelsPerLonDeg: camera.pixelsPerLonDeg,
  };
}

function pointToSegmentDistance(
  p: ScreenPoint,
  a: ScreenPoint,
  b: ScreenPoint,
): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(
    0,
    Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq),
  );
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/**
 * クリック座標に最も近い可視地物をヒットテストで返す（Point 優先）
 */
export function hitTestFeatures(
  point: ScreenPoint,
  layers: readonly MapLayer[],
  camera: MapCamera,
  width: number,
  height: number,
  thresholdPx = 12,
): { layer: MapLayer; feature: MapFeature } | null {
  let bestPoint: { layer: MapLayer; feature: MapFeature; dist: number } | null =
    null;
  let bestLine: { layer: MapLayer; feature: MapFeature; dist: number } | null =
    null;

  for (const layer of layers) {
    if (!layer.visible) continue;
    for (const feature of layer.features) {
      const g = feature.geometry;
      if (g.type === "Point") {
        const sp = projectToScreen(g.coordinates, camera, width, height);
        const dist = Math.hypot(point.x - sp.x, point.y - sp.y);
        if (dist <= thresholdPx && (!bestPoint || dist < bestPoint.dist)) {
          bestPoint = { layer, feature, dist };
        }
      } else if (g.type === "LineString") {
        for (let i = 0; i < g.coordinates.length - 1; i += 1) {
          const a = projectToScreen(g.coordinates[i]!, camera, width, height);
          const b = projectToScreen(
            g.coordinates[i + 1]!,
            camera,
            width,
            height,
          );
          const dist = pointToSegmentDistance(point, a, b);
          if (dist <= thresholdPx && (!bestLine || dist < bestLine.dist)) {
            bestLine = { layer, feature, dist };
          }
        }
      } else {
        for (const ring of g.coordinates) {
          for (let i = 0; i < ring.length - 1; i += 1) {
            const a = projectToScreen(ring[i]!, camera, width, height);
            const b = projectToScreen(ring[i + 1]!, camera, width, height);
            const dist = pointToSegmentDistance(point, a, b);
            if (dist <= thresholdPx && (!bestLine || dist < bestLine.dist)) {
              bestLine = { layer, feature, dist };
            }
          }
        }
      }
    }
  }

  const hit = bestPoint ?? bestLine;
  return hit ? { layer: hit.layer, feature: hit.feature } : null;
}
