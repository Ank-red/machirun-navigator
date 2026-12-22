<!-- アプリ共通ヘッダー（ブランドロゴテキスト・更新通知・ダウンロードリンク・タブ切替・テーマ切替） -->
<script lang="ts">
  import { IS_TAURI } from "../core/platform.ts";
  import { MACHIRUN_DOWNLOAD_SITE_URL } from "../core/releaseSemver.ts";
  import {
    applyDesktopUpdate,
    desktopState,
  } from "../states/desktopState.svelte.ts";
  import {
    cycleNavigatorTheme,
    getNavigatorThemeIcon,
    getNavigatorThemeLabel,
    navState,
  } from "../states/navigatorState.svelte.ts";
  import BrandWordmark from "./BrandWordmark.svelte";
</script>

<header class="surface-container app-header">
  <nav class="wrap-safe">
    <span class="brand-group">
      <BrandWordmark height="var(--header-wordmark-h, 1.625rem)" />
    </span>
    <div class="max"></div>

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
        href={MACHIRUN_DOWNLOAD_SITE_URL}
        target="_blank"
        rel="noopener noreferrer"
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

<style>
  .app-header {
    position: sticky;
    top: var(--ank-safe-top, 0px);
    z-index: 20;
    padding-inline: 0.75rem;
    border-block-end: 1px solid var(--outline-variant);
    --header-wordmark-h: 1.625rem;
  }

  .wrap-safe {
    min-inline-size: 0;
    min-block-size: 3.25rem;
    gap: 0.45rem;
  }

  .brand-group {
    display: inline-flex;
    align-items: center;
    min-inline-size: 0;
    flex-shrink: 1;
    overflow: hidden;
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

  @media (max-width: 600px) {
    .app-header {
      padding-inline: 0.45rem;
      --header-wordmark-h: 1.25rem;
    }

    .wrap-safe {
      min-block-size: 3rem;
      gap: 0.25rem;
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
    .app-header {
      --header-wordmark-h: 1rem;
    }

    .app-tabs button i {
      display: none;
    }
  }
</style>
