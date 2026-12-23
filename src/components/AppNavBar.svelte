<!-- 単一 DOM 構成で PC 上部バー／モバイル下部ボトムバーへ CSS Grid 配置切替する機能切替タブバー -->
<script lang="ts">
  import { IS_TAURI } from "../core/platform.ts";
  import { buildNavigationItems } from "../core/settingsCategories.ts";
  import {
    navState,
    openSettingsDialog,
    selectWorkspaceTab,
  } from "../states/navigatorState.svelte.ts";

  const items = buildNavigationItems(IS_TAURI);
</script>

<nav class="app-nav surface-container" aria-label="ナビゲーション">
  {#each items as item (item.id)}
    {@const isActive =
      item.kind === "dialog"
        ? navState.settingsOpen
        : navState.activeTab === item.id &&
          (item.id === "explore" ? !navState.drawerOpen : navState.drawerOpen)}
    <button
      type="button"
      class={["transparent nav-item", isActive && "is-active"]}
      aria-current={item.kind === "tab" && isActive ? "page" : undefined}
      aria-haspopup={item.kind === "dialog" ? "dialog" : undefined}
      aria-expanded={item.kind === "dialog"
        ? navState.settingsOpen
        : item.id !== "explore"
          ? isActive
          : undefined}
      aria-keyshortcuts={item.kind === "dialog"
        ? "Control+, Meta+,"
        : undefined}
      title={item.kind === "dialog" ? "設定 (Ctrl+,)" : undefined}
      data-nav-id={item.id}
      onclick={() => {
        if (item.kind === "dialog") {
          openSettingsDialog("map");
        } else if (item.id !== "settings") {
          selectWorkspaceTab(item.id);
        }
      }}
    >
      <i class="nav-icon" aria-hidden="true">{item.icon}</i>
      <span class="nav-label">{item.label}</span>
    </button>
  {/each}
</nav>

<style>
  /* PC 広幅（>= 760px）: グリッド上端のコンパクトな上部ナビゲーションバー */
  .app-nav {
    grid-row: 1;
    grid-column: 1;
    display: flex;
    align-items: center;
    justify-content: flex-start;
    gap: 0.25rem;
    padding: 0.3rem 0.75rem;
    margin: 0;
    border-block-end: 1px solid var(--outline-variant);
    z-index: 18;
    min-inline-size: 0;
    overflow-x: auto;
  }

  .nav-item {
    display: inline-flex;
    flex-direction: row;
    align-items: center;
    justify-content: center;
    gap: 0.4rem;
    block-size: 2.25rem;
    min-inline-size: 0;
    padding-inline: 0.85rem;
    margin: 0;
    border-radius: 9999px;
    color: var(--on-surface-variant);
    font-size: 0.86rem;
    font-weight: 500;
    white-space: nowrap;
    flex-shrink: 0;
    transition:
      background-color 140ms ease,
      color 140ms ease;
  }

  .nav-item:hover {
    background-color: var(--surface-container-highest);
    color: var(--on-surface);
  }

  .nav-item.is-active {
    background-color: var(--secondary-container);
    color: var(--on-secondary-container);
    font-weight: 600;
  }

  .nav-icon {
    font-size: 1.2rem;
    line-height: 1;
  }

  .nav-label {
    line-height: 1.2;
  }

  /* モバイル狭幅（< 760px）: 同一 DOM 要素を CSS Grid 配置のみで画面下部ボトムバーへ移動 */
  @media (max-width: 759.98px) {
    .app-nav {
      grid-row: 2;
      grid-column: 1;
      justify-content: space-around;
      gap: 0.1rem;
      padding: 0.25rem 0.35rem calc(0.25rem + env(safe-area-inset-bottom, 0px));
      border-block-end: none;
      border-block-start: 1px solid var(--outline-variant);
      overflow-x: hidden;
    }

    .nav-item {
      flex: 1 1 0;
      flex-direction: column;
      gap: 0.15rem;
      block-size: 3.5rem;
      padding: 0.25rem 0.2rem;
      border-radius: 0.85rem;
      font-size: 0.7rem;
    }

    .nav-icon {
      font-size: 1.3rem;
    }
  }
</style>
