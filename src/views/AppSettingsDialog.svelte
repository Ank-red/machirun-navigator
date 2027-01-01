<!-- 共通 SettingsDialog / AboutPanel / UpdatePanel を用いた地図・VR・連携・ソフトウェア情報ダイアログ -->
<script lang="ts">
  import type { SegmentedItem, ThemeMode } from "aquarim";
  import {
    AboutPanel,
    Accordion,
    Badge,
    Button,
    Card,
    Checkbox,
    Chip,
    SegmentedButton,
    SettingsDialog,
    TextInput,
    UpdatePanel,
  } from "aquarim/svelte";
  import { IS_TAURI } from "../core/platform.ts";
  import { buildSettingsCategories } from "../core/settingsCategories.ts";
  import type { SettingsCategoryId } from "../core/settingsCategories.ts";
  import type { UpdateChannel } from "../core/types.ts";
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

  const THEME_OPTIONS: readonly SegmentedItem<ThemeMode>[] = [
    { value: "system", label: "システム", icon: "brightness_auto" },
    { value: "light", label: "ライト", icon: "light_mode" },
    { value: "dark", label: "ダーク", icon: "dark_mode" },
  ];

  const infoState = new InfoState();
  const categories = buildSettingsCategories(IS_TAURI);
  const iconSrc = `${import.meta.env.BASE_URL}icon.svg`;

  let layerSearchQuery = $state("");

  const downloadBytesLabel = $derived(
    infoState.formatDownloadBytes(desktopState.updateProgressEvent),
  );

  const filteredSettingsLayers = $derived.by(() => {
    const q = layerSearchQuery.trim().toLowerCase();
    if (!q) return mapState.layers;
    return mapState.layers.filter((layer) =>
      layer.entry.name.toLowerCase().includes(q),
    );
  });

  function isThemeMode(val: string): val is ThemeMode {
    return val === "system" || val === "light" || val === "dark";
  }

  function isSettingsCategoryId(val: string): val is SettingsCategoryId {
    return (
      val === "map" || val === "vr" || val === "integration" || val === "about"
    );
  }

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
  bind:activeCategoryId={
    () => uiState.settingsCategoryId,
    (next) => {
      if (isSettingsCategoryId(next)) {
        uiState.settingsCategoryId = next;
      }
    }
  }
  title="設定"
  dismissible={!desktopState.isUpdating}
  onClose={() => uiState.closeSettingsDialog()}
>
  {#snippet panel(category)}
    {#if category.id === "map"}
      <div class="aq-stack aq-gap-4">
        <Card headingLevel={3} title="表示テーマ" icon="palette">
          <SegmentedButton
            value={uiState.themeMode}
            options={THEME_OPTIONS}
            ariaLabel="表示テーマ"
            onChange={(val) => {
              if (isThemeMode(val)) {
                uiState.setThemeMode(val);
              }
            }}
          />
        </Card>

        {#if mapState.basemaps.length > 0}
          <Card headingLevel={3} title="背景地図" icon="map">
            <div class="aq-cluster" role="group" aria-label="背景地図">
              {#each mapState.basemaps as entry (entry.id)}
                <Chip
                  label={entry.label}
                  selected={mapState.activeBasemapId === entry.id}
                  onClick={() => mapState.setActiveBasemapId(entry.id)}
                />
              {/each}
            </div>
          </Card>
        {/if}

        <Card headingLevel={3} title="地図データ" icon="public">
          {#snippet headerActions()}
            <Button
              variant="outlined"
              size="sm"
              icon="refresh"
              disabled={mapState.loading}
              onClick={() =>
                void loadNavigatorMap({
                  bustCache: true,
                  preserveViewport: true,
                  activeCategoryChipId: searchState.activeChipId,
                })}
            >
              最新の地図に更新
            </Button>
          {/snippet}

          <p class="aq-muted meta-text">
            {mapState.worldName || "町林市"}
            {#if mapState.dataVersion}
              · <span class="mono">{mapState.dataVersion}</span>
            {/if}
          </p>
        </Card>

        <Card headingLevel={3} title="レイヤー表示" icon="layers">
          <div class="aq-stack aq-gap-3">
            {#if mapState.layers.length > 5}
              <TextInput
                type="search"
                bind:value={layerSearchQuery}
                ariaLabel="レイヤー名で絞り込み"
                placeholder="レイヤー名で絞り込み..."
              />
            {/if}

            <div class="layer-list">
              {#each filteredSettingsLayers as layer (layer.entry.id)}
                <div class="layer-row">
                  <Checkbox
                    checked={layer.visible}
                    label={layer.entry.name}
                    onChange={(checked) =>
                      mapState.setLayerVisible(layer.entry.id, checked)}
                  />
                  <Badge
                    value={layer.collection.features.length}
                    tone="neutral"
                  />
                </div>
              {/each}
            </div>
          </div>
        </Card>
      </div>
    {:else if category.id === "vr" && IS_TAURI}
      <DesktopSettingsCard section="vr" />
    {:else if category.id === "integration" && IS_TAURI}
      <DesktopSettingsCard section="osc-telemetry" />
    {:else if category.id === "about"}
      <div class="aq-stack aq-gap-4" {@attach delegateExternalLinks}>
        <AboutPanel
          appName={infoState.title}
          version={infoState.version}
          description={infoState.description}
          license={infoState.license}
          licenseUrl="https://www.gnu.org/licenses/gpl-3.0.html"
          author={infoState.authorName}
          authorUrl={infoState.authorUrl}
          repositoryUrl={infoState.repositoryUrl}
          repositoryLabel="GitHub"
          {iconSrc}
          iconAlt={infoState.title}
          licenses={infoState.aboutLicenses}
          releases={infoState.aboutReleases}
        >
          {#snippet extraSection()}
            {#if IS_TAURI}
              <UpdatePanel
                currentVersion={infoState.version}
                channel={infoState.updateChannel}
                channels={infoState.channelOptions}
                isSupported={true}
                isChecking={infoState.isCheckingUpdate}
                isUpdating={desktopState.isUpdating}
                progressPercent={desktopState.updateProgress}
                progressDetail={downloadBytesLabel || undefined}
                availableUpdate={desktopState.availableUpdate}
                availableMajorUpdate={desktopState.availableMajorUpdate}
                errorMessage={infoState.updateErrorMessage ||
                  desktopState.updateError ||
                  undefined}
                statusMessage={infoState.updateStatusMessage || undefined}
                onChannelChange={(next) => {
                  const ch: UpdateChannel =
                    next === "pre-release" ? "pre-release" : "stable";
                  if (infoState.updateChannel !== ch) {
                    void infoState.changeChannel(
                      ch,
                      (summary) => {
                        desktopState.availableUpdate = summary.sameMajor;
                        desktopState.availableMajorUpdate =
                          summary.majorUpgrade;
                      },
                      desktopState.isUpdating,
                    );
                  }
                }}
                onCheck={() =>
                  void infoState.checkUpdate((summary) => {
                    desktopState.availableUpdate = summary.sameMajor;
                    desktopState.availableMajorUpdate = summary.majorUpgrade;
                  }, desktopState.isUpdating)}
                onInstall={(scope) => void applyDesktopUpdate(scope)}
              />
            {:else}
              <Card
                variant="filled"
                headingLevel={4}
                title="デスクトップ版アプリ"
                subtitle="VRChat 現在地連携・SteamVR オーバーレイ・自動更新は、Windows / Linux 向けデスクトップ版で利用できます。"
                icon="desktop_windows"
              >
                <div class="aq-cluster">
                  <Button
                    variant="filled"
                    size="sm"
                    icon="install_desktop"
                    onClick={() =>
                      void infoState.openExternalUrl(infoState.downloadSiteUrl)}
                  >
                    配布ページを開く
                  </Button>
                  <Button
                    variant="outlined"
                    size="sm"
                    icon="directions_bus"
                    onClick={() =>
                      void infoState.openExternalUrl(infoState.portalUrl)}
                  >
                    Machirun ポータル
                  </Button>
                </div>
              </Card>
            {/if}

            <div class="aq-cluster">
              <Button
                variant="outlined"
                size="sm"
                icon="bug_report"
                onClick={() =>
                  void infoState.openExternalUrl(infoState.issuesUrl)}
              >
                Issues
              </Button>
              {#if IS_TAURI}
                <Button
                  variant="outlined"
                  size="sm"
                  icon="map"
                  onClick={() =>
                    void infoState.openExternalUrl(infoState.homepageUrl)}
                >
                  Web 版マップ
                </Button>
                <Button
                  variant="outlined"
                  size="sm"
                  icon="download"
                  onClick={() =>
                    void infoState.openExternalUrl(infoState.downloadSiteUrl)}
                >
                  配布サイト
                </Button>
              {/if}
            </div>
          {/snippet}
        </AboutPanel>

        {#if infoState.readmeHtml}
          <Accordion title="使い方・概要ガイド" icon="menu_book">
            <div class="readme-content">
              {@html infoState.readmeHtml}
            </div>
          </Accordion>
        {/if}
      </div>
    {/if}
  {/snippet}
</SettingsDialog>

<style>
  .layer-list {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    max-block-size: 16rem;
    overflow-y: auto;
  }

  .layer-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: var(--aq-space-2);
  }

  .meta-text {
    margin: 0;
    font-size: 0.84rem;
  }

  .readme-content {
    line-height: 1.65;
    overflow-wrap: anywhere;
  }

  .readme-content :global(img) {
    max-inline-size: 100%;
    block-size: auto;
    border-radius: var(--aq-radius-sm);
  }

  .readme-content :global(pre) {
    padding: 0.75rem;
    overflow-x: auto;
    background: var(--surface-container-highest);
    border-radius: var(--aq-radius-sm);
  }
</style>
