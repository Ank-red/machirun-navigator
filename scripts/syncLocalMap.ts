/**
 * ローカルの GeoJSON レイヤーおよび任意タイル設定を public/local-map/ へ安全に同期し MapManifestV2
 * を生成する補助スクリプト
 */

import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, extname, join, resolve } from "node:path";
import type {
  MapLayerCategory,
  MapLayerManifestEntry,
  MapManifestV2,
  MapTileManifestEntry,
} from "@ankred/toolkit-machirun";
import { MAP_CATEGORY_SPECS } from "@ankred/toolkit-machirun/layers";
import {
  classifyLayerFileName,
  formatLayerLabel,
  pickLayerColor,
} from "./layerCatalog.ts";

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function hasForbiddenKeys(
  value: unknown,
  seen = new WeakSet<object>(),
): boolean {
  if (value === null || typeof value !== "object") {
    return false;
  }
  if (seen.has(value)) {
    return false;
  }
  seen.add(value);
  if (Array.isArray(value)) {
    return value.some((item) => hasForbiddenKeys(item, seen));
  }
  for (const key of Object.keys(value)) {
    if (FORBIDDEN_KEYS.has(key)) {
      return true;
    }
    if (hasForbiddenKeys((value as Record<string, unknown>)[key], seen)) {
      return true;
    }
  }
  return false;
}

function safeParseJson(raw: string): unknown {
  return JSON.parse(raw, (key, val: unknown) => {
    if (FORBIDDEN_KEYS.has(key)) {
      return undefined;
    }
    return val;
  });
}

function extractFeatureCount(parsed: unknown): number {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return 0;
  }
  const obj = parsed as Record<string, unknown>;
  const rawType = obj["type"];
  const rawFeatures = obj["features"];
  if (rawType === "FeatureCollection" && Array.isArray(rawFeatures)) {
    return rawFeatures.length;
  }
  if (rawType === "Feature") {
    return 1;
  }
  return 0;
}

function main(): void {
  const rootDir = resolve(import.meta.dir, "..");
  const layersDir = join(rootDir, "layers");
  const outRoot = join(rootDir, "public", "local-map");
  const outLayersDir = join(outRoot, "layers");
  const manifestPath = join(outRoot, "manifest.json");

  mkdirSync(outLayersDir, { recursive: true });

  if (!existsSync(layersDir)) {
    console.warn(
      "[sync:local-map] layers/ が見つかりません。空の MapManifestV2 を出力して続行します。",
    );
    const emptyManifest: MapManifestV2 = {
      schemaVersion: 2,
      generatedAt: new Date().toISOString(),
      layers: [],
    };
    writeFileSync(
      manifestPath,
      JSON.stringify(emptyManifest, null, 2) + "\n",
      "utf8",
    );
    return;
  }

  rmSync(outLayersDir, { recursive: true, force: true });
  mkdirSync(outLayersDir, { recursive: true });

  const entries = readdirSync(layersDir, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isFile() &&
        [".json", ".geojson"].includes(extname(entry.name).toLowerCase()),
    )
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b, "ja"));

  const counts = new Map<MapLayerCategory, number>();
  const manifestLayers: MapLayerManifestEntry[] = [];
  let tiles: MapTileManifestEntry[] | undefined;

  for (const fileName of entries) {
    const safeName = basename(fileName);
    const srcPath = join(layersDir, safeName);
    const raw = readFileSync(srcPath, "utf8");

    let parsed: unknown;
    try {
      parsed = safeParseJson(raw);
    } catch (err) {
      console.warn(
        `[sync:local-map] JSON 解析に失敗したためスキップします: ${safeName} (${String(err)})`,
      );
      continue;
    }

    if (hasForbiddenKeys(parsed)) {
      console.warn(
        `[sync:local-map] 危険なキーを検出したためスキップします: ${safeName}`,
      );
      continue;
    }

    if (safeName.toLowerCase() === "tiles.json") {
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const obj = parsed as Record<string, unknown>;
        const rawUrlTemplate = obj["urlTemplate"];
        if (obj["kind"] === "xyz" && typeof rawUrlTemplate === "string") {
          const rawName = obj["name"];
          const rawMinZoom = obj["minZoom"];
          const rawMaxZoom = obj["maxZoom"];
          tiles = [
            {
              id: "local-xyz",
              name: typeof rawName === "string" ? rawName : "XYZ タイル",
              tileUrlTemplate: rawUrlTemplate,
              minZoom: typeof rawMinZoom === "number" ? rawMinZoom : 0,
              maxZoom: typeof rawMaxZoom === "number" ? rawMaxZoom : 18,
            },
          ];
        }
      }
      continue;
    }

    const destPath = join(outLayersDir, safeName);
    copyFileSync(srcPath, destPath);

    const category = classifyLayerFileName(safeName);
    const idx = counts.get(category) ?? 0;
    counts.set(category, idx + 1);
    const spec = MAP_CATEGORY_SPECS[category];

    manifestLayers.push({
      id: safeName,
      name: formatLayerLabel(safeName),
      category,
      url: `/local-map/layers/${encodeURIComponent(safeName)}`,
      color: pickLayerColor(category, idx),
      zIndex: spec.zIndex,
      defaultVisible: category === "shop" ? false : spec.defaultVisible,
      featureCount: extractFeatureCount(parsed),
    });
  }

  const manifest: MapManifestV2 = {
    schemaVersion: 2,
    generatedAt: new Date().toISOString(),
    layers: manifestLayers,
    ...(tiles ? { tiles } : {}),
  };

  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n", "utf8");
  console.log(
    `[sync:local-map] ${manifestLayers.length} 件のレイヤーを MapManifestV2 として同期しました。`,
  );
}

main();
