/** 公式ダウンロード＆使い方ページ向け Vite ビルド設定 */
import { rmSync } from "node:fs";
import { resolve } from "node:path";
import { createAppDefines, extractAppMeta } from "@ankred/toolkit-dev/vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vite";
import type { Plugin } from "vite";
import packageJson from "./package.json" with { type: "json" };
import { beerCssFontSanitizerPlugin } from "./scripts/viteBeerCssFonts.ts";
import {
  patchReadmeDefines,
  readmeAssetsPlugin,
} from "./scripts/viteReadmeAssets.ts";

/** 本番ビルド出力 `dist-site/` から未公開ローカル地図コピーを除外するプラグイン */
function excludeLocalMapPlugin(rootDir: string): Plugin {
  return {
    name: "exclude-local-map-from-dist-site",
    apply: "build",
    closeBundle() {
      const target = resolve(rootDir, "dist-site", "local-map");
      rmSync(target, { recursive: true, force: true });
    },
  };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export default defineConfig(() => {
  const appMeta = extractAppMeta(packageJson, {
    APP_TITLE: packageJson.appTitle || "Machirun Navigator",
  });

  return {
    root: resolve(import.meta.dirname, "site"),
    base: "./",
    publicDir: resolve(import.meta.dirname, "public"),
    define: patchReadmeDefines(
      createAppDefines({
        packageJson,
        cwd: import.meta.dirname,
        includeChangelog: true,
        changelogFormat: "flat",
        includeReadme: true,
        overrides: {
          APP_TITLE: appMeta.APP_TITLE,
        },
      }),
      appMeta.APP_REPOSITORY_URL,
    ),
    plugins: [
      beerCssFontSanitizerPlugin(),
      readmeAssetsPlugin(import.meta.dirname),
      {
        name: "html-transform-site",
        transformIndexHtml: {
          order: "pre",
          handler: (html: string): string =>
            html.replace(/\{(.*?)\}/g, (match: string, key: string) =>
              key in appMeta
                ? escapeHtml(
                    String(appMeta[key as keyof typeof appMeta] ?? match),
                  )
                : match,
            ),
        },
      },
      svelte(),
      excludeLocalMapPlugin(import.meta.dirname),
    ],
    clearScreen: false,
    server: {
      port: 5176,
      strictPort: true,
    },
    build: {
      outDir: resolve(import.meta.dirname, "dist-site"),
      emptyOutDir: true,
      rollupOptions: {
        input: resolve(import.meta.dirname, "site/index.html"),
        output: {
          entryFileNames: "assets/[name].[hash].js",
          chunkFileNames: "assets/[name].[hash].js",
          assetFileNames: "assets/[name].[hash].[ext]",
        },
      },
    },
  };
});
