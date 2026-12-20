/** Vite ビルド設定（デスクトップアプリ／Web ビューア共通） */
import { createAppDefines, extractAppMeta } from "@ankred/toolkit-dev/vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vite";
import packageJson from "./package.json" with { type: "json" };
import {
  patchReadmeDefines,
  readmeAssetsPlugin,
} from "./scripts/viteReadmeAssets.ts";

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
    plugins: [readmeAssetsPlugin(import.meta.dirname), svelte()],
    clearScreen: false,
    server: {
      port: 5175,
      strictPort: true,
    },
  };
});
