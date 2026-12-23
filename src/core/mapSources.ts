/** 配信ソース解決・マニフェスト互換正規化・地理／ワールド境界変換モジュール */

import { geoToWorld, worldToGeo } from "@ankred/toolkit-machirun/geo";
import { validateMapAssetUrl } from "@ankred/toolkit-machirun/layers";
import type {
  GeoBounds,
  MapManifestV2,
  WorldBounds2D,
  WorldCoordinateTransform,
} from "@ankred/toolkit-machirun";
import type { MapSourceProfile } from "./types.ts";

/** 既定のローカルマップマニフェスト URL */
export const DEFAULT_LOCAL_MANIFEST_URL = "/local-map/manifest.json";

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

/**
 * 既存 v1/旧形式 `manifest.json`（`fileName` 配列）を
 * `normalizeMapManifest` が受理可能な形式へ薄く変換する
 */
export function adaptLegacyManifestInput(
  raw: unknown,
  layersBaseUrl: string,
): unknown {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return raw;
  }
  const obj = raw as Record<string, unknown>;
  if (obj.schemaVersion === 2 || !Array.isArray(obj.layers)) {
    return raw;
  }
  const base = layersBaseUrl.endsWith("/")
    ? layersBaseUrl
    : `${layersBaseUrl}/`;
  const adaptedLayers = obj.layers.map((item) => {
    if (
      item &&
      typeof item === "object" &&
      !Array.isArray(item) &&
      typeof (item as Record<string, unknown>).fileName === "string"
    ) {
      const fileName = String((item as Record<string, unknown>).fileName);
      return {
        id: fileName,
        file: `${base}${encodeURIComponent(fileName)}`,
      };
    }
    return item;
  });
  return {
    schemaVersion: 1,
    ...(typeof obj.generatedAt === "string"
      ? { generatedAt: obj.generatedAt }
      : {}),
    layers: adaptedLayers,
  };
}

/**
 * マニフェスト配信 URL を検証する（`https:` または同一オリジン `/` のみ許可）
 */
export function validateManifestUrl(rawUrl: string): string | null {
  const safe = validateMapAssetUrl(rawUrl);
  if (!safe) return null;
  if (safe.startsWith("data:") || safe.startsWith("blob:")) {
    return null;
  }
  return safe;
}

/**
 * `manifest.json` URL から同じディレクトリのベース URL（末尾 `/`）を導出する
 */
export function deriveBaseUrlFromManifestUrl(manifestUrl: string): string {
  const clean = manifestUrl.split("?")[0]?.split("#")[0] ?? manifestUrl;
  const slashIdx = clean.lastIndexOf("/");
  if (slashIdx < 0) return "/";
  return `${clean.slice(0, slashIdx + 1)}`;
}

/**
 * マニフェスト URL と環境変数 `VITE_MAP_MANIFEST_URL` から既定ソース一覧を構築する
 */
export function buildInitialMapSources(
  envManifestUrl: string | undefined,
  includeTauriFolder: boolean,
): MapSourceProfile[] {
  const sources: MapSourceProfile[] = [
    {
      kind: "local",
      label: "ローカルマップ (/local-map/)",
      manifestUrl: DEFAULT_LOCAL_MANIFEST_URL,
    },
  ];
  const trimmedEnv = envManifestUrl?.trim() ?? "";
  const validRemote = trimmedEnv ? validateManifestUrl(trimmedEnv) : null;
  if (validRemote) {
    sources.push({
      kind: "remote",
      label: "リモート配信 (環境設定)",
      manifestUrl: validRemote,
    });
  }
  if (includeTauriFolder) {
    sources.push({
      kind: "tauri-folder",
      label: "PC 内の地図フォルダ",
      manifestUrl: "",
    });
  }
  return sources;
}

/**
 * マニフェストに `coordinateTransform` が無い場合、地理境界中心から簡易変換を生成する
 */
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

/**
 * 地理境界 `GeoBounds` をワールド平面境界 `WorldBounds2D` へ変換する
 */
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

/**
 * ワールド平面境界 `WorldBounds2D` を地理境界 `GeoBounds` へ変換する
 */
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

/**
 * 地理境界に収まる初期ズームレベルを簡易算出する
 */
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

/**
 * マニフェストの座標 URL が絶対パスか相対パスかを考慮してローカルフォルダ内相対パスへ正規化する
 */
export function extractRelativeAssetPath(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (
    !trimmed ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("http://")
  ) {
    return null;
  }
  const withoutLeading = trimmed.replace(/^\/+/, "");
  try {
    return decodeURIComponent(withoutLeading);
  } catch {
    return withoutLeading;
  }
}

/**
 * レイヤー定義から最初に見つかった背景タイル設定を取り出す
 */
export function getPrimaryManifestTilePreset(
  manifest: MapManifestV2,
): NonNullable<MapManifestV2["tiles"]>[number] | null {
  if (!manifest.tiles || manifest.tiles.length === 0) return null;
  return manifest.tiles[0] ?? null;
}
