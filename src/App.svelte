<!-- アプリ全体のシェル（ヘッダー・タブ切替・初回マニフェスト読込・Tauri 専用更新通知） -->
<script lang="ts">
  import { onMount } from "svelte";
  import { IS_TAURI } from "./core/platform.ts";
  import {
    applyDesktopUpdate,
    desktopState,
    initializeDesktopServices,
  } from "./states/desktopState.svelte.ts";
  import {
    cycleNavigatorTheme,
    getNavigatorThemeIcon,
    getNavigatorThemeLabel,
    loadCloudMap,
    navState,
  } from "./states/navigatorState.svelte.ts";
  import InfoView from "./views/Info.svelte";
  import MapView from "./views/Map.svelte";

  onMount(() => {
    void loadCloudMap();
    if (IS_TAURI) {
      return initializeDesktopServices();
    }
    return undefined;
  });
</script>

<header class="surface-container app-header">
  <nav class="wrap-safe">
    <i class="primary-text">map</i>
    <h6 class="max app-title">{__APP_TITLE__}</h6>

    {#if IS_TAURI && desktopState.availableUpdate}
      <button
        type="button"
        class="primary small"
        disabled={desktopState.isUpdating}
        onclick={() => void applyDesktopUpdate("same-major")}
        title={`最新バージョン v${desktopState.availableUpdate.version} が利用可能です`}
      >
        <i>system_update_alt</i>
        <span>
          {desktopState.isUpdating
            ? `更新中 (${desktopState.updateProgress}%)`
            : `v${desktopState.availableUpdate.version} に更新`}
        </span>
      </button>
    {/if}

    {#if !IS_TAURI}
      <a class="button border small" href="/download/">
        <i>download</i>
        <span class="m l">デスクトップ版</span>
      </a>
    {/if}

    <div class="tabs app-tabs" role="tablist" aria-label="表示切替">
      <button
        type="button"
        class={["transparent", navState.activeTab === "map" && "active"]}
        onclick={() => (navState.activeTab = "map")}
      >
        <i>explore</i>
        <span>マップ</span>
      </button>
      <button
        type="button"
        class={["transparent", navState.activeTab === "info" && "active"]}
        onclick={() => (navState.activeTab = "info")}
      >
        <i>info</i>
        <span>情報</span>
      </button>
    </div>

    <button
      type="button"
      class="circle transparent"
      aria-label={`テーマ切替（現在: ${getNavigatorThemeLabel()}）`}
      title={`テーマ: ${getNavigatorThemeLabel()}`}
      onclick={cycleNavigatorTheme}
    >
      <i>{getNavigatorThemeIcon()}</i>
    </button>
  </nav>
</header>

<main class="app-main">
  {#if navState.activeTab === "map"}
    <MapView />
  {:else}
    <InfoView />
  {/if}
</main>

<style>
  .app-header {
    position: sticky;
    top: 0;
    z-index: 20;
    padding-inline: 0.75rem;
    border-block-end: 1px solid var(--outline-variant);
  }

  .wrap-safe {
    min-inline-size: 0;
    gap: 0.5rem;
  }

  .app-title {
    margin: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .app-tabs {
    border: none;
  }

  .app-main {
    inline-size: 100%;
    max-inline-size: 100%;
    padding: 0.75rem;
    box-sizing: border-box;
  }
</style>
