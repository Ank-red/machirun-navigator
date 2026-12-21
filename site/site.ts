/** 公式ダウンロード＆使い方ガイドページのマウントエントリ */

import "beercss";
import "material-dynamic-colors";
import "@fontsource-variable/noto-sans-jp";
import "../src/app.css";
import "./site.css";
import { mount } from "svelte";
import Site from "./Site.svelte";

const app = mount(Site, {
  target: document.getElementById("app")!,
});

export default app;
