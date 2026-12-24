<!-- Tauri / PWA Window Controls Overlay 向けのカスタムウィンドウタイトルバー -->
<script lang="ts">
  import { BarTitle as ToolkitBarTitle } from "@ankred/toolkit-ui/svelte";
  import { windowState } from "../states/windowState.svelte.ts";

  let {
    title = "Machirun Navigator",
    version = __APP_VERSION__,
  }: {
    /** タイトルバーに表示するアプリ名 */
    title?: string;
    /** タイトルバーに表示するバージョン文字列 */
    version?: string;
  } = $props();
</script>

<ToolkitBarTitle
  {title}
  {version}
  icon="map"
  visibility="auto"
  position="flow"
  windowAdapter={windowState.adapter}
/>
