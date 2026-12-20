<!-- @ankred/toolkit-machirun 統合マップ・レイヤー・オルソ調整・経路探索・Tauri 連携ビュー -->
<script lang="ts">
  import {
    MapCanvas,
    MapFeatureSheet,
    MapLayerPanel,
    MapRoutePanel,
  } from "@ankred/toolkit-machirun/svelte";
  import { IS_TAURI } from "../core/platform.ts";
  import {
    addLocalGeoJsonFiles,
    assignRouteEndpointFromHit,
    clearActiveRoute,
    fitAllVisibleLayers,
    focusRouteStep,
    getDataSourceOptions,
    loadManifestFromUrl,
    navState,
    pickAndLoadLocalMapFolder,
    runRouteSearch,
    setLayerVisible,
    switchDataSource,
    updateMapBackground,
  } from "../states/navigatorState.svelte.ts";
  import DesktopSettingsCard from "./DesktopSettingsCard.svelte";
  import OrthoAdjustCard from "./OrthoAdjustCard.svelte";

  let panelOpen = $state(true);
  let uploadNotice = $state("");
  let activePanelTab = $state<"layers" | "route" | "desktop">("layers");

  const dataSourceOptions = $derived(getDataSourceOptions());

  async function handleGeoJsonUpload(ev: Event): Promise<void> {
    const input = ev.currentTarget as HTMLInputElement;
    if (!input.files || input.files.length === 0) return;
    const count = await addLocalGeoJsonFiles(input.files);
    uploadNotice = `${count} 件のローカルレイヤーを追加しました。`;
    input.value = "";
  }

  function handleZoomDelta(delta: number): void {
    navState.mapZoom = Math.max(1, Math.min(20, navState.mapZoom + delta));
  }
</script>

<div class={["map-layout", !panelOpen && "panel-collapsed"]}>
  {#if panelOpen}
    <aside class="panel-column">
      <div class="panel-tabs" role="tablist" aria-label="マップ操作パネル切替">
        <button
          type="button"
          class={[
            "small max",
            activePanelTab === "layers" ? "primary" : "border",
          ]}
          onclick={() => (activePanelTab = "layers")}
        >
          <i>layers</i>
          <span>レイヤー</span>
        </button>
        <button
          type="button"
          class={[
            "small max",
            activePanelTab === "route" ? "primary" : "border",
          ]}
          onclick={() => (activePanelTab = "route")}
        >
          <i>route</i>
          <span>経路</span>
        </button>
        {#if IS_TAURI}
          <button
            type="button"
            class={[
              "small max",
              activePanelTab === "desktop" ? "primary" : "border",
            ]}
            onclick={() => (activePanelTab = "desktop")}
          >
            <i>settings_input_antenna</i>
            <span>連携</span>
          </button>
        {/if}
      </div>

      {#if navState.errorMessage}
        <div class="error-container padding round small-text">
          {navState.errorMessage}
        </div>
      {/if}

      {#if navState.noticeMessage}
        <div class="surface-container-high padding round small-text">
          {navState.noticeMessage}
        </div>
      {/if}

      {#if activePanelTab === "layers"}
        <MapLayerPanel
          layers={navState.layers}
          background={navState.background}
          bind:searchQuery={navState.layerSearchQuery}
          {dataSourceOptions}
          activeDataSourceId={navState.activeSourceId}
          onToggleLayer={setLayerVisible}
          onBackgroundChange={updateMapBackground}
          onDataSourceChange={(id) => void switchDataSource(id)}
        />

        {#if navState.activeSourceId === "remote"}
          <article class="border no-elevate source-card">
            <h6 class="small">リモートマニフェスト配信</h6>
            <div class="field label border small">
              <input
                id="nav-remote-manifest-url"
                type="url"
                bind:value={navState.customRemoteManifestUrl}
                placeholder="https://example.com/map/manifest.json"
              />
              <label for="nav-remote-manifest-url"
                >manifest.json URL (HTTPS)</label
              >
            </div>
            <button
              type="button"
              class="small responsive"
              onclick={() =>
                void loadManifestFromUrl(
                  navState.customRemoteManifestUrl,
                  "remote",
                )}
            >
              <i>cloud_download</i>
              <span>リモート地図を読み込む</span>
            </button>
          </article>
        {/if}

        <article class="border no-elevate source-card">
          <div class="row wrap">
            <label class="button small border">
              <i>upload_file</i>
              <span>GeoJSON 追加</span>
              <input
                type="file"
                accept=".json,.geojson"
                multiple
                hidden
                onchange={handleGeoJsonUpload}
              />
            </label>
            {#if IS_TAURI}
              <button
                type="button"
                class="small border"
                onclick={() => void pickAndLoadLocalMapFolder()}
              >
                <i>folder_open</i>
                <span>ローカルフォルダ読込</span>
              </button>
            {/if}
          </div>
          {#if IS_TAURI && navState.localFolderPath}
            <p class="small-text muted no-margin path-text">
              読込元: {navState.localFolderPath}
            </p>
          {/if}
          {#if uploadNotice}
            <p class="small-text primary-text no-margin">{uploadNotice}</p>
          {/if}
        </article>

        <OrthoAdjustCard />
      {:else if activePanelTab === "route"}
        <MapRoutePanel
          nodes={navState.routeEndpoints}
          bind:startId={navState.routeStartId}
          bind:goalId={navState.routeGoalId}
          routePlan={navState.routePlan}
          progress={navState.routeProgress}
          onFindRoute={runRouteSearch}
          onClearRoute={clearActiveRoute}
          onSelectStep={focusRouteStep}
        />
        <p class="small-text muted no-margin padding-inline">
          探索対象エッジ数: {navState.roadEdgeCount}（地図上の施設を選択して出発地・目的地に指定できます）
        </p>
      {:else if IS_TAURI}
        <DesktopSettingsCard />
      {/if}
    </aside>
  {/if}

  <section class="map-stage surface-container-low">
    <MapCanvas
      layers={navState.layers}
      background={navState.background}
      coordinateTransform={navState.coordinateTransform}
      bind:center={navState.mapCenter}
      bind:zoom={navState.mapZoom}
      selectedFeature={navState.selectedHit?.feature ?? null}
      routePlan={navState.routePlan}
      position={navState.currentPosition}
      onSelectFeature={(hit) => (navState.selectedHit = hit)}
      ariaLabel="町林市インタラクティブ地図"
    />

    <div class="map-toolbar">
      <button
        type="button"
        class="circle small surface-container-high"
        title={panelOpen ? "パネルを隠す" : "パネルを表示"}
        aria-label={panelOpen ? "パネルを隠す" : "パネルを表示"}
        onclick={() => (panelOpen = !panelOpen)}
      >
        <i>{panelOpen ? "left_panel_close" : "left_panel_open"}</i>
      </button>
      <button
        type="button"
        class="circle small surface-container-high"
        title="拡大"
        aria-label="拡大"
        onclick={() => handleZoomDelta(1)}
      >
        <i>add</i>
      </button>
      <button
        type="button"
        class="circle small surface-container-high"
        title="縮小"
        aria-label="縮小"
        onclick={() => handleZoomDelta(-1)}
      >
        <i>remove</i>
      </button>
      <button
        type="button"
        class="circle small surface-container-high"
        title="全体表示"
        aria-label="全体表示"
        onclick={fitAllVisibleLayers}
      >
        <i>fit_screen</i>
      </button>
    </div>

    {#if navState.selectedHit}
      <div class="detail-overlay">
        <MapFeatureSheet
          hit={navState.selectedHit}
          onClose={() => (navState.selectedHit = null)}
          onSetRouteStart={(hit) => {
            assignRouteEndpointFromHit(hit, "start");
            activePanelTab = "route";
          }}
          onSetRouteGoal={(hit) => {
            assignRouteEndpointFromHit(hit, "goal");
            activePanelTab = "route";
          }}
        />
      </div>
    {/if}

    {#if navState.loading}
      <div class="status-chip surface-container-high">
        <progress class="circle small"></progress>
        <span>レイヤー読込中…</span>
      </div>
    {/if}
  </section>
</div>

<style>
  .map-layout {
    display: grid;
    grid-template-columns: minmax(290px, 360px) minmax(0, 1fr);
    gap: 0.75rem;
    align-items: start;
  }

  .map-layout.panel-collapsed {
    grid-template-columns: minmax(0, 1fr);
  }

  .panel-column {
    display: flex;
    flex-direction: column;
    gap: 0.65rem;
    min-inline-size: 0;
    max-block-size: calc(100dvh - 5.5rem);
    overflow-y: auto;
    padding-inline-end: 0.15rem;
  }

  .panel-tabs {
    display: flex;
    gap: 0.35rem;
  }

  .panel-tabs button {
    margin: 0;
  }

  .source-card {
    display: flex;
    flex-direction: column;
    gap: 0.55rem;
    margin: 0;
    padding: 0.8rem;
  }

  .path-text {
    overflow-wrap: anywhere;
  }

  .map-stage {
    position: relative;
    min-inline-size: 0;
    inline-size: 100%;
    block-size: calc(100dvh - 5.5rem);
    min-block-size: 440px;
    border-radius: 1rem;
    overflow: hidden;
    border: 1px solid var(--outline-variant);
  }

  .map-toolbar {
    position: absolute;
    top: 0.75rem;
    right: 0.75rem;
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
    z-index: 5;
  }

  .detail-overlay {
    position: absolute;
    left: 0.75rem;
    bottom: 0.75rem;
    max-inline-size: min(360px, calc(100% - 1.5rem));
    max-block-size: 45%;
    overflow-y: auto;
    z-index: 5;
  }

  .status-chip {
    position: absolute;
    top: 0.75rem;
    left: 0.75rem;
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.35rem 0.75rem;
    border-radius: 999px;
    font-size: 0.85rem;
    z-index: 5;
  }

  .muted {
    opacity: 0.78;
  }

  .padding-inline {
    padding-inline: 0.25rem;
  }

  @media (max-width: 860px) {
    .map-layout {
      grid-template-columns: minmax(0, 1fr);
    }

    .panel-column {
      max-block-size: none;
    }

    .map-stage {
      block-size: 56dvh;
      min-block-size: 360px;
    }
  }
</style>
