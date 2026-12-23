/** Machirun Navigator のエントリポイント（BeerCSS・UI 共通スタイル・フォント・テーマ初期化・Web 限定 PWA 登録・App マウント） */

import "beercss";
import "material-dynamic-colors";
import "@fontsource-variable/noto-sans-jp";
import "@fontsource/monaspace-neon";
import "@ankred/toolkit-ui/styles.css";
import "./app.css";
import { mount } from "svelte";
import { registerSW } from "virtual:pwa-register";
import App from "./App.svelte";
import { IS_TAURI } from "./core/platform.ts";
import { initializeNavigatorTheme } from "./states/navigatorState.svelte.ts";

initializeNavigatorTheme();

if (!IS_TAURI && "serviceWorker" in navigator) {
  registerSW({ immediate: true });
}

const app = mount(App, {
  target: document.body,
});

export default app;
