<!-- アプリ全体のシェル（カスタムタイトルバー・ヘッダー・タブ切替・初回マニフェスト読込・Tauri 専用更新通知・VR 同期） -->
<script lang="ts">
  import { onMount, untrack } from "svelte";
  import BarHeader from "./components/BarHeader.svelte";
  import BarTitle from "./components/BarTitle.svelte";
  import { IS_TAURI } from "./core/platform.ts";
  import {
    desktopState,
    initializeDesktopServices,
  } from "./states/desktopState.svelte.ts";
  import { loadCloudMap, navState } from "./states/navigatorState.svelte.ts";
  import {
    initializeVrOverlay,
    syncVrOverlayPanelNow,
    vrOverlayState,
  } from "./states/vrOverlayState.svelte.ts";
  import InfoView from "./views/Info.svelte";
  import MapView from "./views/Map.svelte";

  onMount(() => {
    void loadCloudMap();
    if (IS_TAURI) {
      const cleanupDesktop = initializeDesktopServices();
      const cleanupVr = initializeVrOverlay();
      return () => {
        cleanupVr();
        cleanupDesktop();
      };
    }
    return undefined;
  });

  $effect(() => {
    if (!IS_TAURI) return;
    void navState.layers;
    void navState.mapCenter;
    void navState.coordinateTransform;
    void navState.routePlan;
    void navState.routeProgress;
    void navState.routeGoalId;
    void navState.travelMode;
    void navState.orientationMode;
    void navState.currentPosition;
    void desktopState.oscListening;
    void vrOverlayState.config.placement;
    void vrOverlayState.status.running;
    void vrOverlayState.status.steamvrConnected;
    void vrOverlayState.status.visible;
    void vrOverlayState.status.isActivePeer;
    void vrOverlayState.status.peers.length;
    void vrOverlayState.previewVisible;
    untrack(() => {
      syncVrOverlayPanelNow();
    });
  });
</script>

<BarTitle />

<div class="app-shell">
  <BarHeader />

  <main class="app-main">
    {#if navState.activeTab === "map"}
      <MapView />
    {:else}
      <InfoView />
    {/if}
  </main>
</div>

<style>
  .app-shell {
    min-block-size: 100dvh;
    padding-top: var(--ank-safe-top, 0px);
    padding-inline-start: env(safe-area-inset-left, 0px);
    padding-inline-end: env(safe-area-inset-right, 0px);
    padding-bottom: env(safe-area-inset-bottom, 0px);
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
  }

  .app-main {
    flex: 1 1 auto;
    inline-size: 100%;
    max-inline-size: 100%;
    padding: 0.75rem;
    box-sizing: border-box;
  }
</style>
