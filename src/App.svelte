<!-- アプリ全体のシェル（flow タイトルバー・単一 DOM 上下レスポンシブナビ・全面地図・共通設定ダイアログ） -->
<script lang="ts">
  import { onMount } from "svelte";
  import AppNavBar from "./components/AppNavBar.svelte";
  import BarTitle from "./components/BarTitle.svelte";
  import { resolveGlobalShortcutAction } from "./core/keyboardShortcuts.ts";
  import { IS_TAURI } from "./core/platform.ts";
  import {
    desktopState,
    initializeDesktopServices,
  } from "./states/desktopState.svelte.ts";
  import { loadNavigatorMap } from "./states/routeState.svelte.ts";
  import { searchState } from "./states/searchState.svelte.ts";
  import { uiState } from "./states/uiState.svelte.ts";
  import { initializeVrOverlay } from "./states/vrOverlayState.svelte.ts";
  import AppSettingsDialog from "./views/AppSettingsDialog.svelte";
  import MapView from "./views/Map.svelte";

  function getPlaceSearchInput(): HTMLInputElement | null {
    return document.querySelector<HTMLInputElement>(
      "[data-place-search-input]",
    );
  }

  function handleWindowKeydown(event: KeyboardEvent): void {
    const searchInput = getPlaceSearchInput();
    const action = resolveGlobalShortcutAction(event, {
      settingsOpen: uiState.settingsOpen,
      settingsDismissible: !desktopState.isUpdating,
      selectedHitOpen: searchState.selectedHit !== null,
      drawerOpen: uiState.drawerOpen,
      searchActive: searchState.isActive,
      searchInputFocused:
        searchInput !== null && document.activeElement === searchInput,
    });
    if (action.type === "none") return;
    event.preventDefault();
    switch (action.type) {
      case "toggle-settings":
        if (uiState.settingsOpen) uiState.closeSettingsDialog();
        else uiState.openSettingsDialog("map");
        break;
      case "focus-search":
        searchInput?.focus();
        break;
      case "close-settings":
        uiState.closeSettingsDialog();
        break;
      case "close-detail":
        searchState.selectedHit = null;
        break;
      case "close-drawer":
        uiState.closeDrawer();
        break;
      case "clear-search":
        searchState.clear();
        break;
      case "blur-search":
        searchInput?.blur();
        break;
    }
  }

  onMount(() => {
    window.addEventListener("keydown", handleWindowKeydown);
    void loadNavigatorMap({
      activeCategoryChipId: searchState.activeChipId,
    });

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
</script>

<div class="navigator-shell">
  <BarTitle />

  <div class="app-grid">
    <AppNavBar />

    <main id="navigator-main-workspace" class="map-workspace">
      <MapView />
    </main>
  </div>
</div>

<AppSettingsDialog />

<style>
  .app-grid {
    display: grid;
    flex: 1 1 auto;
    grid-template-rows: auto minmax(0, 1fr);
    grid-template-columns: minmax(0, 1fr);
    inline-size: 100%;
    min-block-size: 0;
    overflow: hidden;
  }

  .map-workspace {
    grid-area: 2 / 1;
    inline-size: 100%;
    min-inline-size: 0;
    min-block-size: 0;
    overflow: clip;
  }

  .navigator-shell {
    display: flex;
    flex-direction: column;
    inline-size: 100%;
    block-size: 100dvh;
    overflow: hidden;
    color: var(--on-background);
    background-color: var(--background);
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
