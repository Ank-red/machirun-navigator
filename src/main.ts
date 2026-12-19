/** Machirun Navigator のエントリポイント（BeerCSS 読込・テーマ初期化・App マウント） */

import "beercss";
import "material-dynamic-colors";
import "./app.css";
import { mount } from "svelte";
import App from "./App.svelte";
import { initializeNavigatorTheme } from "./states/navigatorState.svelte.ts";

initializeNavigatorTheme();

const app = mount(App, {
  target: document.body,
});

export default app;
