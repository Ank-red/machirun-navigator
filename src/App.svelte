<!-- アプリ全体のシェル（flow タイトルバー・スリムヘッダー・単一 DOM 上下レスポンシブナビ・全面地図・共通設定ダイアログ） -->
<script lang="ts">
  import { onMount } from "svelte";
  import AppNavBar from "./components/AppNavBar.svelte";
  import BarHeader from "./components/BarHeader.svelte";
  import BarTitle from "./components/BarTitle.svelte";
  import { resolveGlobalShortcutAction } from "./core/keyboardShortcuts.ts";
  import { IS_TAURI } from "./core/platform.ts";
  import { initializeDesktopServices } from "./states/desktopState.svelte.ts";
  import { loadNavigatorMap } from "./states/routeStore.svelte.ts";
  import { searchStore } from "./states/searchStore.svelte.ts";
  import { uiStore } from "./states/uiStore.svelte.ts";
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
      settingsOpen: uiStore.settingsOpen,
      selectedHitOpen: searchStore.selectedHit !== null,
      drawerOpen: uiStore.drawerOpen,
      searchActive: searchStore.isActive,
      searchInputFocused:
        searchInput !== null && document.activeElement === searchInput,
    });
    if (action.type === "none") return;
    event.preventDefault();
    switch (action.type) {
      case "toggle-settings":
        if (uiStore.settingsOpen) uiStore.closeSettingsDialog();
        else uiStore.openSettingsDialog("map");
        break;
      case "focus-search":
        searchInput?.focus();
        break;
      case "close-settings":
        uiStore.closeSettingsDialog();
        break;
      case "close-detail":
        searchStore.selectedHit = null;
        break;
      case "close-drawer":
        uiStore.drawerOpen = false;
        break;
      case "clear-search":
        searchStore.clear();
        break;
      case "blur-search":
        searchInput?.blur();
        break;
    }
  }

  onMount(() => {
    window.addEventListener("keydown", handleWindowKeydown);
    void loadNavigatorMap({
      activeCategoryChipId: searchStore.activeChipId,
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
