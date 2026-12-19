/** ローカルの GeoJSON レイヤーおよび任意タイル設定を public/local-map/ へ安全に同期して manifest.json を生成する開発補助スクリプト */

import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, extname, join, resolve } from "node:path";

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

interface ManifestLayerEntry {
  fileName: string;
  size: number;
  featureCount: number;
  updatedAt: string;
}

interface LocalMapManifest {
  generatedAt: string;
  sourceDir: string;
  totalLayers: number;
  layers: ManifestLayerEntry[];
  tiles: unknown | null;
}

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
  return JSON.parse(raw, (key, val) => {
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
  if (obj.type === "FeatureCollection" && Array.isArray(obj.features)) {
    return obj.features.length;
  }
  if (obj.type === "Feature") {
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
      "[sync:local-map] layers/ が見つかりません。空の manifest.json を出力して続行します。",
    );
    const emptyManifest: LocalMapManifest = {
      generatedAt: new Date().toISOString(),
      sourceDir: "layers",
      totalLayers: 0,
      layers: [],
      tiles: null,
    };
    writeFileSync(
      manifestPath,
      JSON.stringify(emptyManifest, null, 2) + "\n",
      "utf8",
    );
    return;
  }

  // 既存コピーを掃除して最新構成に同期する
  rmSync(outLayersDir, { recursive: true, force: true });
  mkdirSync(outLayersDir, { recursive: true });

  const entries = readdirSync(layersDir, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isFile() && extname(entry.name).toLowerCase() === ".json",
    )
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b, "ja"));

  const manifestLayers: ManifestLayerEntry[] = [];
  let tilesConfig: unknown | null = null;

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
      tilesConfig = parsed;
      continue;
    }

    const destPath = join(outLayersDir, safeName);
    copyFileSync(srcPath, destPath);
    const stat = statSync(srcPath);

    manifestLayers.push({
      fileName: safeName,
      size: stat.size,
      featureCount: extractFeatureCount(parsed),
      updatedAt: stat.mtime.toISOString(),
    });
  }

  const manifest: LocalMapManifest = {
    generatedAt: new Date().toISOString(),
    sourceDir: "layers",
    totalLayers: manifestLayers.length,
    layers: manifestLayers,
    tiles: tilesConfig,
  };

  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n", "utf8");
  console.log(
    `[sync:local-map] ${manifestLayers.length} 件のレイヤーを public/local-map/ へ同期しました。`,
  );
}

main();
