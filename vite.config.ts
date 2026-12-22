/** Vite ビルド設定（デスクトップアプリ／Web PWA 共通） */
import { rmSync } from "node:fs";
import { resolve } from "node:path";
import { createAppDefines, extractAppMeta } from "@ankred/toolkit-dev/vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import type { Plugin } from "vite";
import packageJson from "./package.json" with { type: "json" };
import { beerCssFontSanitizerPlugin } from "./scripts/viteBeerCssFonts.ts";
import {
  patchReadmeDefines,
  readmeAssetsPlugin,
} from "./scripts/viteReadmeAssets.ts";

/** 本番ビルド出力 `dist/` から未公開ローカル地図コピーを除外するプラグイン */
function excludeLocalMapPlugin(rootDir: string): Plugin {
  return {
    name: "exclude-local-map-from-dist",
    apply: "build",
    closeBundle() {
      const target = resolve(rootDir, "dist", "local-map");
      rmSync(target, { recursive: true, force: true });
    },
  };
}

export default defineConfig(() => {
  const appMeta = extractAppMeta(packageJson, {
    APP_TITLE: packageJson.appTitle || "Machirun Navigator",
  });

  return {
    define: patchReadmeDefines(
      createAppDefines({
        packageJson,
        cwd: import.meta.dirname,
        includeReadme: true,
        includeChangelog: true,
        changelogFormat: "flat",
        overrides: {
          APP_TITLE: appMeta.APP_TITLE,
        },
      }),
      appMeta.APP_REPOSITORY_URL,
    ),
    plugins: [
      beerCssFontSanitizerPlugin(),
      readmeAssetsPlugin(import.meta.dirname),
      svelte(),
      VitePWA({
        registerType: "autoUpdate",
        injectRegister: false,
        manifest: {
          name: "Machirun Navigator",
          short_name: "Navigator",
          description: "町林市インタラクティブ地図・路線・経路案内アプリ",
          display: "standalone",
          lang: "ja",
          theme_color: "#0b57d0",
          background_color: "#f8f9ff",
          start_url: "/",
          scope: "/",
          icons: [
            {
              src: "/icons/icon-192.png",
              sizes: "192x192",
              type: "image/png",
              purpose: "any",
            },
            {
              src: "/icons/icon-512.png",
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
          navigateFallback: "index.html",
          navigateFallbackDenylist: [/^\/download(?:\/|$)/],
          globPatterns: ["**/*.{js,css,html,ico,png,svg,woff2}"],
          globIgnores: [
            "local-map/**",
            "download/**",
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
              urlPattern: /^https:\/\/maps\.machirun\.ank\.red\/v1\//,
              handler: "NetworkOnly",
            },
            {
              urlPattern: /^https:\/\/maps\.machirun\.ank\.red\/.*[?&]_cb=/,
              handler: "NetworkOnly",
            },
            {
              urlPattern: /^https:\/\/maps\.machirun\.ank\.red\//,
              handler: "NetworkFirst",
              options: {
                cacheName: "machirun-cloud-maps",
                networkTimeoutSeconds: 4,
                expiration: {
                  maxEntries: 64,
                  maxAgeSeconds: 86400,
                },
                cacheableResponse: {
                  statuses: [200],
                },
              },
            },
          ],
        },
      }),
      excludeLocalMapPlugin(import.meta.dirname),
    ],
    clearScreen: false,
    server: {
      port: 5175,
      strictPort: true,
    },
  };
});
