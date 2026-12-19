import { createAppDefines } from "@ankred/toolkit-dev/vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vite";
import packageJson from "./package.json" with { type: "json" };

export default defineConfig({
  define: createAppDefines({
    packageJson,
    includeReadme: true,
  }),
  plugins: [svelte()],
});
