/**
 * Machirun Navigator のエントリポイント（`aquarim` スタイル・フォント・テーマ初期化・Web 限定 PWA 登録・App
 * マウント）
 */

import "@fontsource-variable/noto-sans-jp";
import "@fontsource/monaspace-neon";
import "aquarim/styles.css";
import "./app.css";
import { mount } from "svelte";
import App from "./App.svelte";
import { registerNavigatorIcons } from "./core/navigatorIcons.ts";
import { IS_TAURI } from "./core/platform.ts";
import { uiState } from "./states/uiState.svelte.ts";

registerNavigatorIcons();
uiState.initTheme();

if (
  !(typeof __IS_TAURI_BUILD__ === "boolean" && __IS_TAURI_BUILD__) &&
  !IS_TAURI &&
  "serviceWorker" in navigator
) {
  void import("virtual:pwa-register").then(({ registerSW }) => {
    registerSW({ immediate: true });
  });
}

const app = mount(App, {
  target: document.body,
});

export default app;
