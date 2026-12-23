<!-- アプリ全体のシェル（flow タイトルバー・スリムヘッダー・単一 DOM 上下レスポンシブナビ・全面地図・共通設定ダイアログ） -->
<script lang="ts">
  import { onMount, untrack } from "svelte";
  import AppNavBar from "./components/AppNavBar.svelte";
  import BarHeader from "./components/BarHeader.svelte";
  import BarTitle from "./components/BarTitle.svelte";
  import { resolveGlobalShortcutAction } from "./core/keyboardShortcuts.ts";
  import type { KeyboardShortcutAction } from "./core/keyboardShortcuts.ts";
  import { IS_TAURI } from "./core/platform.ts";
  import {
    desktopState,
    initializeDesktopServices,
  } from "./states/desktopState.svelte.ts";
  import {
    clearPlaceSearch,
    closeSettingsDialog,
    loadCloudMap,
    navState,
    openSettingsDialog,
  } from "./states/navigatorState.svelte.ts";
  import {
    initializeVrOverlay,
    syncVrOverlayPanelNow,
    vrOverlayState,
  } from "./states/vrOverlayState.svelte.ts";
  import AppSettingsDialog from "./views/AppSettingsDialog.svelte";
  import MapView from "./views/Map.svelte";

  function getPlaceSearchInput(): HTMLInputElement | null {
    return document.querySelector<HTMLInputElement>(
      "[data-place-search-input]",
    );
  }

  const shortcutHandlers: Record<KeyboardShortcutAction["type"], () => void> = {
    "toggle-settings": () => {
      if (navState.settingsOpen) {
        closeSettingsDialog();
      } else {
        openSettingsDialog("map");
      }
    },
    "focus-search": () => {
      getPlaceSearchInput()?.focus();
    },
    "close-settings": () => {
      closeSettingsDialog();
    },
    "close-detail": () => {
      navState.selectedHit = null;
    },
    "close-drawer": () => {
      navState.drawerOpen = false;
    },
    "clear-search": () => {
      clearPlaceSearch();
    },
    "blur-search": () => {
      getPlaceSearchInput()?.blur();
    },
    none: () => {},
  };

  function handleWindowKeydown(event: KeyboardEvent): void {
    const searchInput = getPlaceSearchInput();
    const action = resolveGlobalShortcutAction(event, {
      settingsOpen: navState.settingsOpen,
      selectedHitOpen: navState.selectedHit !== null,
      drawerOpen: navState.drawerOpen,
      searchActive:
        navState.placeSearchQuery.trim().length > 0 ||
        navState.activeCategoryChipId !== null,
      searchInputFocused:
        searchInput !== null && document.activeElement === searchInput,
    });
    if (action.type === "none") return;
    event.preventDefault();
    shortcutHandlers[action.type]();
  }

  onMount(() => {
    window.addEventListener("keydown", handleWindowKeydown);
    void loadCloudMap();
    if (IS_TAURI) {
      const cleanupDesktop = initializeDesktopServices();
      const cleanupVr = initializeVrOverlay();
      return () => {
        window.removeEventListener("keydown", handleWindowKeydown);
        cleanupVr();
        cleanupDesktop();
      };
    }
    return () => {
      window.removeEventListener("keydown", handleWindowKeydown);
    };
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
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto minmax(0, 1fr);
    grid-template-areas: none;
    overflow: hidden;
  }

  .map-workspace {
    grid-area: 2 / 1;
    min-block-size: 0;
    min-inline-size: 0;
    inline-size: 100%;
    overflow: clip;
  }

  @media (max-width: 759.98px) {
    .app-grid {
      grid-template-rows: minmax(0, 1fr) auto;
    }

    .map-workspace {
      grid-area: 1 / 1;
    }
  }
</style>
