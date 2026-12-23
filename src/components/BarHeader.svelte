<!-- アプリ共通スリムヘッダー（ブランドロゴテキスト・Tauri 更新通知・Web 限定配布リンク・テーマ切替） -->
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
  } from "../states/navigatorState.svelte.ts";
  import BrandWordmark from "./BrandWordmark.svelte";
</script>

<header class="surface-container app-header">
  <div class="header-row">
    <h1 class="brand-group">
      <BrandWordmark height="var(--header-wordmark-h, 1.45rem)" />
    </h1>
    <div class="header-spacer"></div>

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
        <span class="update-label-full mono">
          {desktopState.isUpdating
            ? `更新中 (${desktopState.updateProgress}%)`
            : `v${desktopState.availableUpdate.version} に更新`}
        </span>
        <span class="update-label-short mono">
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

    <button
      type="button"
      class="circle transparent small theme-btn"
      aria-label={`テーマ切替（現在: ${getNavigatorThemeLabel()}）`}
      title={`テーマ: ${getNavigatorThemeLabel()}`}
      onclick={cycleNavigatorTheme}
    >
      <i>{getNavigatorThemeIcon()}</i>
    </button>
  </div>
</header>

<style>
  .app-header {
    position: relative;
    z-index: 20;
    flex-shrink: 0;
    padding-inline: 0.75rem;
    border-block-end: 1px solid var(--outline-variant);
    --header-wordmark-h: 1.45rem;
  }

  .header-row {
    display: flex;
    align-items: center;
    min-inline-size: 0;
    min-block-size: 2.75rem;
    gap: 0.4rem;
  }

  .header-spacer {
    flex: 1 1 auto;
    min-inline-size: 0.25rem;
  }

  .brand-group {
    display: inline-flex;
    align-items: center;
    min-inline-size: 0;
    flex-shrink: 1;
    overflow: hidden;
    margin: 0;
    font-size: inherit;
    font-weight: inherit;
    line-height: inherit;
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

  @media (max-width: 759.98px) {
    .app-header {
      padding-inline: 0.55rem;
      --header-wordmark-h: 1.2rem;
    }

    .header-row {
      min-block-size: 2.5rem;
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

    .theme-btn {
      --_size: 2rem;
    }
  }
</style>
