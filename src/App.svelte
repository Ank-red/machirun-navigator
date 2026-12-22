<!-- アプリ全体のシェル（ヘッダー・タブ切替・初回マニフェスト読込・Tauri 専用更新通知・VR 同期） -->
<script lang="ts">
  import { onMount, untrack } from "svelte";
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

<header class="surface-container app-header">
  <nav class="wrap-safe">
    <i class="primary-text app-brand-icon">map</i>
    <h6 class="max app-title">{__APP_TITLE__}</h6>

    {#if IS_TAURI && desktopState.availableUpdate}
      <button
        type="button"
        class="primary small update-btn"
        disabled={desktopState.isUpdating}
        onclick={() => void applyDesktopUpdate("same-major")}
        aria-label={`v${desktopState.availableUpdate.version} に更新`}
        title={`最新バージョン v${desktopState.availableUpdate.version} が利用可能です`}
      >
        <i>system_update_alt</i>
        <span class="update-label-full">
          {desktopState.isUpdating
            ? `更新中 (${desktopState.updateProgress}%)`
            : `v${desktopState.availableUpdate.version} に更新`}
        </span>
        <span class="update-label-short">
          {desktopState.isUpdating
            ? `${desktopState.updateProgress}%`
            : `v${desktopState.availableUpdate.version}`}
        </span>
      </button>
    {/if}

    {#if !IS_TAURI}
      <a
        class="button border small download-link"
        href="/download/"
        aria-label="デスクトップ版をダウンロード"
        title="デスクトップ版"
      >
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
      class="circle transparent theme-btn"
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
    gap: 0.45rem;
  }

  .app-title {
    margin: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .app-tabs {
    border: none;
    flex-shrink: 0;
  }

  .update-btn,
  .download-link,
  .theme-btn {
    flex-shrink: 0;
    margin: 0;
  }

  .update-label-short {
    display: none;
  }

  .app-main {
    inline-size: 100%;
    max-inline-size: 100%;
    padding: 0.75rem;
    box-sizing: border-box;
  }

  @media (max-width: 600px) {
    .app-header {
      padding-inline: 0.45rem;
    }

    .wrap-safe {
      gap: 0.25rem;
    }

    .app-brand-icon {
      font-size: 1.25rem;
    }

    .app-title {
      font-size: 0.92rem;
      letter-spacing: 0;
    }

    .update-label-full {
      display: none;
    }

    .update-label-short {
      display: inline;
    }

    .download-link {
      block-size: 2rem;
      inline-size: 2rem;
      min-inline-size: 0;
      padding: 0;
      justify-content: center;
    }

    .app-tabs button {
      padding-inline: 0.5rem;
      block-size: 2rem;
      font-size: 0.8rem;
      gap: 0.2rem;
    }

    .theme-btn {
      --_size: 2rem;
    }
  }

  @media (max-width: 460px) {
    .app-tabs button i {
      display: none;
    }
  }
</style>
