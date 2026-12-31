<!-- 単一 DOM 構成で PC 上部バー／モバイル下部ボトムバーへ CSS Grid 配置切替する機能切替タブバー -->
<script lang="ts">
  import { Icon } from "aquarim/svelte";
  import { IS_TAURI } from "../core/platform.ts";
  import { buildNavigationItems } from "../core/settingsCategories.ts";
  import type { NavigationItemSpec } from "../core/settingsCategories.ts";
  import { searchState } from "../states/searchState.svelte.ts";
  import { uiState } from "../states/uiState.svelte.ts";

  const items = buildNavigationItems(IS_TAURI);

  function isNavItemActive(item: NavigationItemSpec): boolean {
    if (item.kind === "dialog") {
      return uiState.settingsOpen;
    }
    if (item.id === "explore") {
      return !uiState.drawerOpen;
    }
    return uiState.drawerOpen && uiState.activeTab === item.id;
  }

  function resolveAriaExpanded(item: NavigationItemSpec): boolean | undefined {
    if (item.kind === "dialog") {
      return uiState.settingsOpen;
    }
    if (item.id === "explore") {
      return undefined;
    }
    return isNavItemActive(item);
  }
</script>

<nav class="app-nav" aria-label="ナビゲーション">
  {#each items as item (item.id)}
    <button
      type="button"
      class={isNavItemActive(item) ? "nav-item is-active" : "nav-item"}
      aria-current={item.kind === "tab" && isNavItemActive(item)
        ? "page"
        : undefined}
      aria-haspopup={item.kind === "dialog" ? "dialog" : undefined}
      aria-expanded={resolveAriaExpanded(item)}
      aria-keyshortcuts={item.kind === "dialog"
        ? "Control+, Meta+,"
        : undefined}
      title={item.kind === "dialog" ? "設定 (Ctrl+,)" : undefined}
      data-nav-id={item.id}
      onclick={() => {
        if (item.kind === "dialog") {
          uiState.openSettingsDialog("map");
        } else if (item.id !== "settings") {
          uiState.selectWorkspaceTab(item.id);
          if (uiState.drawerOpen) {
            searchState.resultsCollapsed = true;
            searchState.selectedHit = null;
          }
        }
      }}
    >
      <Icon name={item.icon} size="1.2rem" />
      <span class="nav-label">{item.label}</span>
    </button>
  {/each}
</nav>

<style>
  .app-nav {
    z-index: 25;
    display: flex;
    grid-row: 1;
    grid-column: 1;
    justify-content: flex-start;
    align-items: center;
    gap: 0.25rem;
    min-inline-size: 0;
    margin: 0;
    padding: 0.3rem 0.75rem;
    overflow-x: auto;
    background-color: var(--surface-container);
    border-block-end: 1px solid var(--outline-variant);
  }

  .nav-item {
    display: inline-flex;
    flex-shrink: 0;
    flex-direction: row;
    justify-content: center;
    align-items: center;
    gap: 0.4rem;
    min-inline-size: 0;
    block-size: 2.25rem;
    margin: 0;
    padding-inline: 0.85rem;
    font: inherit;
    font-size: 0.86rem;
    font-weight: 500;
    white-space: nowrap;
    color: var(--on-surface-variant);
    background: transparent;
    border: 0;
    border-radius: var(--aq-radius-full);
    transition:
      background-color 140ms ease,
      color 140ms ease;
    cursor: pointer;
  }

  .nav-item:hover {
    color: var(--on-surface);
    background-color: var(--surface-container-highest);
  }

  .nav-item.is-active {
    font-weight: 600;
    color: var(--on-secondary-container);
    background-color: var(--secondary-container);
  }

  .nav-label {
    line-height: 1.2;
  }

  @media (max-width: 759.98px) {
    .app-nav {
      grid-row: 2;
      grid-column: 1;
      justify-content: space-around;
      gap: 0.1rem;
      padding: 0.25rem 0.35rem calc(0.25rem + env(safe-area-inset-bottom, 0px));
      overflow-x: hidden;
      border-block-start: 1px solid var(--outline-variant);
      border-block-end: none;
    }

    .nav-item {
      flex: 1 1 0;
      flex-direction: column;
      gap: 0.15rem;
      block-size: 3.5rem;
      padding: 0.25rem 0.2rem;
      font-size: 0.7rem;
      border-radius: 0.85rem;
    }
  }
</style>
