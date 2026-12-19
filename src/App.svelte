<!-- アプリ全体のシェル（ヘッダー・タブ切替・初回マニフェスト読込） -->
<script lang="ts">
  import { onMount } from "svelte";
  import {
    cycleNavigatorTheme,
    getNavigatorThemeIcon,
    getNavigatorThemeLabel,
    loadManifestLayers,
    navState,
  } from "./states/navigatorState.svelte.ts";
  import GuideView from "./views/Guide.svelte";
  import MapView from "./views/Map.svelte";

  onMount(() => {
    void loadManifestLayers();
  });
</script>

<header class="surface-container app-header">
  <nav class="wrap-safe">
    <i class="primary-text">map</i>
    <h6 class="max app-title">{__APP_TITLE__}</h6>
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
        class={["transparent", navState.activeTab === "guide" && "active"]}
        onclick={() => (navState.activeTab = "guide")}
      >
        <i>menu_book</i>
        <span>ガイド</span>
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
    <GuideView />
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
