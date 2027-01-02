<!-- アプリ全体のシェル（aquarim 標準 TectShell + BarTitle + AppNav + 全面地図 + 設定ダイアログ + ToastRegion） -->
<script lang="ts">
  import { AppNav, TectShell, ToastRegion } from "aquarim/svelte";
  import { onMount } from "svelte";
  import BarTitle from "./components/BarTitle.svelte";
  import { resolveGlobalShortcutAction } from "./core/keyboardShortcuts.ts";
  import { IS_TAURI } from "./core/platform.ts";
  import { buildNavigationItems } from "./core/settingsCategories.ts";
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

  const navItems = buildNavigationItems(IS_TAURI);

  function getPlaceSearchInput(): HTMLInputElement | null {
    return document.querySelector<HTMLInputElement>(
      "#navigator-search-host input",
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

<TectShell
  navMode="rail"
  workspaceAs="main"
  skipToId="navigator-main-workspace"
>
  {#snippet titlebar()}
    <BarTitle />
  {/snippet}

  {#snippet nav()}
    <AppNav
      items={navItems}
      activeId={uiState.activeNavId}
      ariaLabel="ナビゲーション"
      onSelect={(id) => {
        const openedDrawer = uiState.selectNavigationItem(id);
        if (openedDrawer) {
          searchState.resultsCollapsed = true;
          searchState.selectedHit = null;
        }
      }}
    />
  {/snippet}

  <MapView id="navigator-main-workspace" />
</TectShell>

<AppSettingsDialog />

<ToastRegion store={uiState.toasts} />
