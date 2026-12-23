<!-- アプリ全体のシェル（flow タイトルバー・スリムヘッダー・単一 DOM 上下レスポンシブナビ・全面地図・共通設定ダイアログ） -->
<script lang="ts">
  import { onMount, untrack } from "svelte";
  import AppNavBar from "./components/AppNavBar.svelte";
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
  import AppSettingsDialog from "./views/AppSettingsDialog.svelte";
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

<div class="ank-app-shell">
  <BarTitle />
  <BarHeader />

  <div class="app-grid">
    <AppNavBar />

    <main class="map-workspace">
      <MapView />
    </main>
  </div>
</div>

<AppSettingsDialog />

<style>
  .app-grid {
    flex: 1 1 auto;
    min-block-size: 0;
    inline-size: 100%;
    display: grid;
    grid-template-rows: auto minmax(0, 1fr);
    overflow: hidden;
  }

  .map-workspace {
    grid-row: 2;
    min-block-size: 0;
    min-inline-size: 0;
    inline-size: 100%;
    overflow: hidden;
  }

  @media (max-width: 759.98px) {
    .app-grid {
      grid-template-rows: minmax(0, 1fr) auto;
    }

    .map-workspace {
      grid-row: 1;
    }
  }
</style>
