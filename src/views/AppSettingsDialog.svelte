<!-- 共通 SettingsDialog / SettingsAboutPanel を用いた地図・VR・連携・ソフトウェア情報ダイアログ -->
<script lang="ts">
  import { MapLayerPanel } from "@ankred/toolkit-machirun/svelte";
  import {
    SettingsAboutPanel,
    SettingsDialog,
  } from "@ankred/toolkit-ui/svelte";
  import type { ThemeMode } from "@ankred/toolkit-ui/svelte";
  import { IS_TAURI } from "../core/platform.ts";
  import { buildSettingsCategories } from "../core/settingsCategories.ts";
  import {
    applyDesktopUpdate,
    desktopState,
  } from "../states/desktopState.svelte.ts";
  import { InfoState } from "../states/infoState.svelte.ts";
  import { mapState } from "../states/mapState.svelte.ts";
  import { loadNavigatorMap } from "../states/routeState.svelte.ts";
  import { searchState } from "../states/searchState.svelte.ts";
  import { uiState } from "../states/uiState.svelte.ts";
  import DesktopSettingsCard from "./DesktopSettingsCard.svelte";

  const infoState = new InfoState();
  const categories = buildSettingsCategories(IS_TAURI);
  const iconSrc = `${import.meta.env.BASE_URL}icon.svg`;

  const themeOptions: ReadonlyArray<{
    readonly value: ThemeMode;
    readonly label: string;
    readonly icon: string;
  }> = [
    { value: "system", label: "システム", icon: "brightness_auto" },
    { value: "light", label: "ライト", icon: "light_mode" },
    { value: "dark", label: "ダーク", icon: "dark_mode" },
  ];

  const downloadBytesLabel = $derived(
    infoState.formatDownloadBytes(desktopState.updateProgressEvent),
  );

  /** 内蔵ガイド内の外部リンククリックをデスクトップ版では外部ブラウザへ委譲する */
  function delegateExternalLinks(node: HTMLElement): () => void {
    const handleClick = (event: MouseEvent): void => {
      if (!IS_TAURI) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest("a[href]");
      if (!(anchor instanceof HTMLAnchorElement)) return;
      const rawHref = anchor.getAttribute("href")?.trim() ?? "";
      if (!rawHref || rawHref.startsWith("#")) return;
      if (!/^https?:/i.test(rawHref)) return;
      event.preventDefault();
      void infoState.openExternalUrl(rawHref);
    };
    node.addEventListener("click", handleClick);
    return () => {
      node.removeEventListener("click", handleClick);
    };
  }
</script>

<SettingsDialog
  bind:open={uiState.settingsOpen}
  {categories}
  bind:activeCategoryId={uiState.settingsCategoryId}
  title="設定"
  onClose={() => uiState.closeSettingsDialog()}
>
  {#snippet panel(category)}
    {#if category.id === "map"}
      <div class="settings-section">
        <div class="settings-block">
          <h4 class="settings-block-title">表示テーマ</h4>
          <div class="choice-row" role="group" aria-label="表示テーマ">
            {#each themeOptions as option (option.value)}
              <button
                type="button"
                class={[
                  "small",
                  uiState.themeMode === option.value ? "primary" : "border",
                ]}
                aria-pressed={uiState.themeMode === option.value}
                onclick={() => uiState.setThemeMode(option.value)}
              >
                <i>{option.icon}</i>
                <span>{option.label}</span>
              </button>
            {/each}
          </div>
        </div>

        {#if mapState.basemaps.length > 0}
          <div class="settings-block">
            <h4 class="settings-block-title">背景地図</h4>
            <div class="choice-row" role="group" aria-label="背景地図">
              {#each mapState.basemaps as entry (entry.id)}
                <button
                  type="button"
                  class={[
                    "small",
                    mapState.activeBasemapId === entry.id
                      ? "primary"
                      : "border",
                  ]}
                  aria-pressed={mapState.activeBasemapId === entry.id}
                  title={entry.attribution ?? entry.label}
                  onclick={() => mapState.setActiveBasemapId(entry.id)}
                >
                  <span>{entry.label}</span>
                </button>
              {/each}
            </div>
          </div>
        {/if}

        <div class="settings-block">
          <div class="settings-block-header">
            <h4 class="settings-block-title">地図データ</h4>
            <button
              type="button"
              class="small border"
              disabled={mapState.loading}
              onclick={() =>
                void loadNavigatorMap({
                  bustCache: true,
                  preserveViewport: true,
                  activeCategoryChipId: searchState.activeChipId,
                })}
            >
              <i>refresh</i>
              <span>最新の地図に更新</span>
            </button>
          </div>
          {#if mapState.worldName || mapState.dataVersion}
            <p class="small-text muted no-margin">
              {mapState.worldName || "町林市"}
              {#if mapState.dataVersion}
                · <span class="mono">{mapState.dataVersion}</span>
              {/if}
            </p>
          {/if}
        </div>

        <div class="settings-block">
          <h4 class="settings-block-title">レイヤー表示</h4>
          <MapLayerPanel
            layers={mapState.layers}
            background={mapState.background}
            onToggleLayer={(id, visible) =>
              mapState.setLayerVisible(id, visible)}
          />
        </div>
      </div>
    {:else if category.id === "vr" && IS_TAURI}
      <div class="settings-section">
        <DesktopSettingsCard section="vr" />
      </div>
    {:else if category.id === "integration" && IS_TAURI}
      <div class="settings-section">
        <DesktopSettingsCard section="osc-telemetry" />
      </div>
    {:else if category.id === "about"}
      <SettingsAboutPanel
        appName={infoState.title}
        version={infoState.version}
        description={infoState.description}
        license={infoState.license}
        author={infoState.authorName}
        authorUrl={infoState.authorUrl}
        repositoryUrl={infoState.repositoryUrl}
        repositoryLabel="GitHub"
        {iconSrc}
        iconAlt={infoState.title}
        licenses={infoState.settingsLicenses}
        changelog={infoState.settingsChangelog}
      >
        {#snippet updateSection()}
          {#if IS_TAURI}
            <div class="about-update-card fill round">
              <div class="about-update-header">
                <strong class="about-update-title">
                  <i>system_update</i>
                  <span>ソフトウェア更新</span>
                </strong>
                <div
                  role="group"
                  aria-label="更新チャンネル"
                  class="choice-row"
                >
                  {#each infoState.channelOptions as opt (opt.value)}
                    <button
                      type="button"
                      class={infoState.updateChannel === opt.value
                        ? "primary small"
                        : "border small"}
                      aria-pressed={infoState.updateChannel === opt.value}
                      disabled={infoState.isCheckingUpdate ||
                        desktopState.isUpdating}
                      onclick={() => {
                        if (infoState.updateChannel !== opt.value) {
                          void infoState.changeChannel(
                            opt.value,
                            (summary) => {
                              desktopState.availableUpdate = summary.sameMajor;
                              desktopState.availableMajorUpdate =
                                summary.majorUpgrade;
                            },
                            desktopState.isUpdating,
                          );
                        }
                      }}
                    >
                      <span>{opt.label}</span>
                    </button>
                  {/each}
                  <button
                    type="button"
                    class="border small"
                    disabled={infoState.isCheckingUpdate ||
                      desktopState.isUpdating}
                    onclick={() =>
                      void infoState.checkUpdate((summary) => {
                        desktopState.availableUpdate = summary.sameMajor;
                        desktopState.availableMajorUpdate =
                          summary.majorUpgrade;
                      }, desktopState.isUpdating)}
                  >
                    <i>refresh</i>
                    <span>
                      {infoState.isCheckingUpdate ? "確認中..." : "更新を確認"}
                    </span>
                  </button>
                </div>
              </div>

              {#if infoState.isCheckingUpdate}
                <div class="row compact-row small-text muted">
                  <progress class="circle small"></progress>
                  <span>最新リリースを確認しています...</span>
                </div>
              {:else if desktopState.isUpdating}
                <div class="download-box">
                  <div class="row compact-row">
                    <span class="small-text bold max">
                      アップデートをダウンロード・適用しています...
                    </span>
                    <span class="small-text bold mono">
                      {desktopState.updateProgress}%
                    </span>
                  </div>
                  <progress value={desktopState.updateProgress} max="100"
                  ></progress>
                  {#if downloadBytesLabel}
                    <div class="small-text muted mono">
                      {downloadBytesLabel}
                    </div>
                  {/if}
                </div>
              {:else if desktopState.availableUpdate}
                <div class="about-update-header">
                  <div>
                    <div class="bold">
                      新しいバージョン <span class="mono"
                        >v{desktopState.availableUpdate.version}</span
                      > が利用可能です
                    </div>
                    <div class="small-text muted">
                      現在: <span class="mono">v{infoState.version}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    class="primary small"
                    onclick={() => void applyDesktopUpdate("same-major")}
                  >
                    <i>download</i>
                    <span>更新して再起動</span>
                  </button>
                </div>
              {:else if infoState.updateErrorMessage || desktopState.updateError}
                <div class="error-container padding round small-text">
                  {infoState.updateErrorMessage || desktopState.updateError}
                </div>
              {:else if infoState.updateStatusMessage}
                <div class="row compact-row small-text">
                  <i class="primary-text">check_circle</i>
                  <span>{infoState.updateStatusMessage}</span>
                </div>
              {:else}
                <div class="small-text muted">
                  「更新を確認」で最新リリースを確認できます。
                </div>
              {/if}

              {#if !infoState.isCheckingUpdate && !desktopState.isUpdating && desktopState.availableMajorUpdate}
                <div class="major-update-row round">
                  <div class="bold small-text">
                    大型アップデート <span class="mono"
                      >v{desktopState.availableMajorUpdate.version}</span
                    > が利用可能です
                  </div>
                  <button
                    type="button"
                    class="small border"
                    disabled={desktopState.availableUpdate !== null}
                    onclick={() => void applyDesktopUpdate("major")}
                  >
                    <i>upgrade</i>
                    <span>大型アップデートを適用</span>
                  </button>
                </div>
              {/if}
            </div>
          {:else}
            <div class="about-update-card fill round">
              <strong class="about-update-title">
                <i>desktop_windows</i>
                <span>デスクトップ版アプリ</span>
              </strong>
              <p class="small-text muted no-margin">
                VRChat 現在地連携・SteamVR オーバーレイ・自動更新は、Windows /
                Linux 向けデスクトップ版で利用できます。
              </p>
              <div class="choice-row">
                <a
                  class="button primary small"
                  href={infoState.downloadSiteUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <i>install_desktop</i>
                  <span>配布ページを開く</span>
                </a>
                <button
                  type="button"
                  class="border small"
                  onclick={() =>
                    void infoState.openExternalUrl(infoState.portalUrl)}
                >
                  <i>directions_bus</i>
                  <span>Machirun ポータル</span>
                </button>
              </div>
            </div>
          {/if}

          <div class="choice-row link-row">
            <button
              type="button"
              class="border small"
              onclick={() =>
                void infoState.openExternalUrl(infoState.issuesUrl)}
            >
              <i>bug_report</i>
              <span>Issues</span>
            </button>
            {#if IS_TAURI}
              <button
                type="button"
                class="border small"
                onclick={() =>
                  void infoState.openExternalUrl(infoState.homepageUrl)}
              >
                <i>map</i>
                <span>Web 版マップ</span>
              </button>
              <button
                type="button"
                class="border small"
                onclick={() =>
                  void infoState.openExternalUrl(infoState.downloadSiteUrl)}
              >
                <i>download</i>
                <span>配布サイト</span>
              </button>
            {/if}
          </div>

          {#if infoState.readmeHtml}
            <details class="guide-details round">
              <summary class="guide-summary">
                <i>menu_book</i>
                <span>使い方・概要ガイド</span>
              </summary>
              <div class="readme-content" {@attach delegateExternalLinks}>
                <!-- eslint-disable-next-line svelte/no-at-html-tags -->
                {@html infoState.readmeHtml}
              </div>
            </details>
          {/if}
        {/snippet}
      </SettingsAboutPanel>
    {/if}
  {/snippet}
</SettingsDialog>

<style>
  .settings-section {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    min-inline-size: 0;
  }

  .settings-block {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    min-inline-size: 0;
  }

  .settings-block-header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .settings-block-title {
    font-size: 0.92rem;
    font-weight: 600;
    margin: 0;
  }

  .choice-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem;
  }

  .choice-row button,
  .choice-row a {
    margin: 0;
  }

  .about-update-card {
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
    padding: 0.85rem 1rem;
  }

  .about-update-header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .about-update-title {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    font-size: 0.92rem;
  }

  .download-box {
    display: flex;
    flex-direction: column;
    gap: 0.45rem;
  }

  .major-update-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    padding: 0.6rem 0.75rem;
    border: 1px solid rgba(245, 158, 11, 0.55);
  }

  .compact-row {
    align-items: center;
    gap: 0.45rem;
  }

  .link-row {
    margin-block-start: 0.25rem;
  }

  .guide-details {
    border: 1px solid var(--outline-variant);
    padding: 0.55rem 0.85rem;
  }

  .guide-summary {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    cursor: pointer;
    font-size: 0.88rem;
    font-weight: 500;
  }

  .readme-content {
    margin-block-start: 0.65rem;
    overflow-wrap: anywhere;
  }

  .readme-content :global(img) {
    max-inline-size: 100%;
    block-size: auto;
  }

  .readme-content :global(pre) {
    overflow-x: auto;
    padding: 0.75rem;
    border-radius: 0.5rem;
    background: var(--surface-container-highest);
  }

  .muted {
    opacity: 0.78;
  }
</style>
