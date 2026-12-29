/** Vite ビルド設定（デスクトップアプリ／サブパス対応 Web PWA 共通） */
import { rmSync } from "node:fs";
import { resolve } from "node:path";
import {
  createAppDefines,
  extractAppMeta,
  readmeAssetsPlugin,
} from "@ankred/toolkit-dev/vite";
import { beerCssFontSanitizerPlugin } from "@ankred/toolkit-ui/vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vite";
import type { Plugin } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import packageJson from "./package.json" with { type: "json" };

const DEFAULT_MAP_CATALOG_URL = "https://maps.machirun.ank.red/catalog.json";

/** 環境変数 `VITE_BASE_PATH` を先頭・末尾スラッシュ付きの配信ベースパスへ正規化する */
function normalizeBasePath(raw: string | undefined): string {
  const trimmed = raw?.trim() ?? "";
  if (!trimmed || trimmed === "/") return "/";
  const withLeading = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  return withLeading.endsWith("/") ? withLeading : `${withLeading}/`;
}

/** 正規表現メタ文字をエスケープする */
function escapeRegExp(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** 地図カタログ URL からオリジンを解決する */
function resolveMapOrigin(rawCatalogUrl: string | undefined): string {
  const candidate = rawCatalogUrl?.trim() || DEFAULT_MAP_CATALOG_URL;
  try {
    return new URL(candidate).origin;
  } catch {
    return new URL(DEFAULT_MAP_CATALOG_URL).origin;
  }
}

/** 本番ビルド出力ディレクトリから未公開ローカル地図コピーを除外するプラグイン */
function excludeLocalMapPlugin(): Plugin {
  let resolvedOutDir = resolve(import.meta.dirname, "dist");
  return {
    name: "exclude-local-map-from-dist",
    apply: "build",
    configResolved(config) {
      resolvedOutDir = resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      rmSync(resolve(resolvedOutDir, "local-map"), {
        recursive: true,
        force: true,
      });
    },
  };
}

export default defineConfig(() => {
  const basePath = normalizeBasePath(process.env["VITE_BASE_PATH"]);
  const isTauriBuild = Boolean(process.env["TAURI_ENV_PLATFORM"]);
  const mapOrigin = resolveMapOrigin(process.env["VITE_MAP_CATALOG_URL"]);
  const escapedMapOrigin = escapeRegExp(mapOrigin);
  const appMeta = extractAppMeta(packageJson, {
    APP_TITLE: packageJson.appTitle || "Machirun Navigator",
  });

  return {
    base: basePath,
    css: {
      transformer: "lightningcss" as const,
    },
    define: {
      ...createAppDefines({
        packageJson,
        cwd: import.meta.dirname,
        includeReadme: true,
        readmeImageBaseUrl: `${basePath}README/img/`,
        rewriteReadmeRelativeLinks: true,
        includeChangelog: true,
        changelogFormat: "releases",
        overrides: {
          APP_TITLE: appMeta.APP_TITLE,
        },
      }),
      __IS_TAURI_BUILD__: JSON.stringify(isTauriBuild),
    },
    plugins: [
      beerCssFontSanitizerPlugin(),
      readmeAssetsPlugin({
        rootDir: import.meta.dirname,
        urlPrefix: `${basePath}README/img/`,
      }),
      svelte(),
      VitePWA({
        disable: isTauriBuild,
        registerType: "autoUpdate",
        injectRegister: false,
        manifest: {
          id: basePath,
          name: "Machirun Navigator",
          short_name: "Navigator",
          description: "町林市インタラクティブ地図・路線・経路案内アプリ",
          display: "standalone",
          display_override: ["window-controls-overlay", "standalone"],
          lang: "ja",
          theme_color: "#0078b2",
          background_color: "#f8f9ff",
          start_url: basePath,
          scope: basePath,
          icons: [
            {
              src: `${basePath}icons/icon-192.png`,
              sizes: "192x192",
              type: "image/png",
              purpose: "any",
            },
            {
              src: `${basePath}icons/icon-512.png`,
              sizes: "512x512",
              type: "image/png",
              purpose: "any maskable",
            },
          ],
        },
        workbox: {
          cleanupOutdatedCaches: true,
          clientsClaim: true,
          skipWaiting: true,
          navigateFallback: `${basePath}index.html`,
          ...(basePath === "/"
            ? {}
            : {
                navigateFallbackAllowlist: [
                  new RegExp(`^${escapeRegExp(basePath)}`),
                ],
              }),
          navigateFallbackDenylist: [
            new RegExp(
              `^${escapeRegExp(basePath)}(?:download|README)(?:\\/|$)`,
            ),
          ],
          globPatterns: ["**/*.{js,css,html,ico,png,svg,woff2}"],
          globIgnores: [
            "local-map/**",
            "download/**",
            "README/**",
            "**/noto-sans-jp-*.woff2",
          ],
          runtimeCaching: [
            {
              urlPattern: /\/assets\/.*\.woff2$/,
              handler: "CacheFirst",
              options: {
                cacheName: "machirun-fonts",
                expiration: {
                  maxEntries: 200,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [200],
                },
              },
            },
            {
              urlPattern: new RegExp(`^${escapedMapOrigin}\\/v1\\/`),
              handler: "NetworkOnly",
            },
            {
              urlPattern: new RegExp(`^${escapedMapOrigin}\\/`),
              handler: "NetworkFirst",
              options: {
                cacheName: "machirun-cloud-maps",
                networkTimeoutSeconds: 4,
                expiration: {
                  maxEntries: 256,
                  maxAgeSeconds: 60 * 60 * 24 * 7,
                  purgeOnQuotaError: true,
                },
                cacheableResponse: {
                  statuses: [200],
                },
              },
            },
          ],
        },
      }),
      excludeLocalMapPlugin(),
    ],
    clearScreen: false,
    server: {
      port: 5175,
      strictPort: true,
    },
  };
});
