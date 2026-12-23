<!-- Google マップ風全面キャンバス＋フローティング検索窓＋開閉式操作シート＋境界・視点保持ビュー -->
<script lang="ts">
  import { untrack } from "svelte";
  import {
    MapCanvas,
    MapFeatureSheet,
    MapLayerPanel,
    MapRoutePanel,
  } from "@ankred/toolkit-machirun/svelte";
  import { IS_TAURI } from "../core/platform.ts";
  import { CURRENT_POSITION_ENDPOINT_ID } from "../core/routingAdapter.ts";
  import {
    assignRouteEndpointFromHit,
    clearActiveRoute,
    clearPlaceSearch,
    computeHighlightedSearchResults,
    computePlaceSearchResults,
    consumeInitialFitBounds,
    fitAllVisibleLayers,
    focusRouteStep,
    focusSearchResult,
    loadCloudMap,
    navState,
    runRouteSearch,
    setActiveBasemapId,
    setLayerVisible,
    setTravelMode,
    syncSearchReferencePoint,
    toggleCategoryChip,
    toggleOrientationMode,
  } from "../states/navigatorState.svelte.ts";
  import DesktopSettingsCard from "./DesktopSettingsCard.svelte";
  import MapNavHudBanner from "./MapNavHudBanner.svelte";
  import MapSearchPanel from "./MapSearchPanel.svelte";

  type MapCanvasHandle = {
    readonly fitToBounds: (
      bounds: typeof navState.maxBounds,
      paddingPx?: number,
    ) => void;
  };

  let mapCanvasRef = $state<MapCanvasHandle | undefined>(undefined);
  let lastAutoSearchKey = "";

  const searchResults = $derived(computePlaceSearchResults());
  const highlightedResults = $derived(
    computeHighlightedSearchResults(searchResults),
  );
  const hasCurrentPosition = $derived(navState.currentPosition !== null);
  const activeDrawerTitle = $derived.by(() => {
    switch (navState.activeTab) {
      case "route":
        return "経路案内";
      case "layers":
        return "レイヤー・背景";
      case "desktop":
        return "連携・VR オーバーレイ";
      default:
        return "";
    }
  });

  // 初回ロード完了時のみ fitToBounds を 1 回だけ適用し、更新ボタン押下時は視点を保持する
  $effect(() => {
    const canvas = mapCanvasRef;
    void navState.layers;
    if (!canvas) return;
    untrack(() => {
      const pendingBounds = consumeInitialFitBounds();
      if (pendingBounds) {
        canvas.fitToBounds(pendingBounds, 28);
      }
    });
  });

  // 25m グリッド境界を越えた時のみ検索参照座標を更新し、10 Hz OSC での全件再検索を抑止する
  $effect(() => {
    void navState.currentPosition;
    void navState.mapCenter;
    void navState.coordinateTransform;
    untrack(() => {
      syncSearchReferencePoint();
    });
  });

  $effect(() => {
    const start = navState.routeStartId;
    const goal = navState.routeGoalId;
    const mode = navState.travelMode;
    navState.routeStartPinnedByUser = Boolean(
      start && start !== CURRENT_POSITION_ENDPOINT_ID,
    );
    if (!start || !goal) {
      lastAutoSearchKey = "";
      return;
    }
    const key = `${start}\0${goal}\0${mode}`;
    if (key === lastAutoSearchKey) return;
    lastAutoSearchKey = key;
    untrack(() => {
      runRouteSearch(start, goal);
    });
  });
</script>

<section class="map-stage surface-container-low">
  <MapCanvas
    bind:this={mapCanvasRef}
    layers={navState.layers}
    background={navState.background}
    basemaps={navState.basemaps}
    bind:activeBasemapId={navState.activeBasemapId}
    onBasemapChange={setActiveBasemapId}
    showBasemapSwitcher={true}
    coordinateTransform={navState.coordinateTransform}
    bind:center={navState.mapCenter}
    bind:zoom={navState.mapZoom}
    bind:bearingDeg={navState.mapBearingDeg}
    bind:orientationMode={navState.orientationMode}
    bind:followPosition={navState.followPosition}
    maxBounds={navState.maxBounds}
    selectedFeature={navState.selectedHit?.feature ?? null}
    highlightedFeatures={highlightedResults}
    allowHiddenPoiSelect={true}
    showNavigationControls={true}
    routePlan={navState.routePlan}
    position={navState.currentPosition}
    onSelectFeature={(hit) => (navState.selectedHit = hit)}
    ariaLabel="町林市インタラクティブ地図"
  />

  <div class="map-overlay-top">
    <div class="search-column">
      <MapSearchPanel
        bind:query={navState.placeSearchQuery}
        activeChipId={navState.activeCategoryChipId}
        results={searchResults}
        onToggleChip={toggleCategoryChip}
        onClearSearch={clearPlaceSearch}
        onSelectResult={focusSearchResult}
      />

      {#if navState.errorMessage}
        <div
          class="error-container padding round small-text elevate overlay-banner"
        >
          <span>{navState.errorMessage}</span>
          <button
            type="button"
            class="small border"
            disabled={navState.loading}
            onclick={() =>
              void loadCloudMap({ bustCache: true, preserveViewport: true })}
          >
            <i>refresh</i>
            <span>再試行</span>
          </button>
        </div>
      {/if}

      {#if navState.noticeMessage}
        <div
          class="surface-container-high padding round small-text elevate overlay-banner"
        >
          <span>{navState.noticeMessage}</span>
          <button
            type="button"
            class="circle transparent tiny"
            aria-label="通知を閉じる"
            onclick={() => (navState.noticeMessage = "")}
          >
            <i>close</i>
          </button>
        </div>
      {/if}

      {#if navState.drawerOpen && navState.activeTab !== "explore"}
        <aside
          class="floating-drawer surface-container-high elevate"
          aria-label={activeDrawerTitle}
        >
          <header class="drawer-header">
            <h2 class="drawer-title">{activeDrawerTitle}</h2>
            <button
              type="button"
              class="circle transparent small"
              aria-label="パネルを閉じる"
              onclick={() => (navState.drawerOpen = false)}
            >
              <i>close</i>
            </button>
          </header>

          <div class="drawer-body">
            {#if navState.activeTab === "route"}
              <MapRoutePanel
                nodes={navState.routeEndpoints}
                bind:startId={navState.routeStartId}
                bind:goalId={navState.routeGoalId}
                bind:travelMode={navState.travelMode}
                {hasCurrentPosition}
                currentPositionId={CURRENT_POSITION_ENDPOINT_ID}
                routePlan={navState.routePlan}
                progress={navState.routeProgress}
                onFindRoute={(start, goal) => runRouteSearch(start, goal)}
                onClearRoute={clearActiveRoute}
                onSelectStep={focusRouteStep}
                onChangeTravelMode={setTravelMode}
              />
              <p class="small-text muted no-margin">
                地図上の建物・施設・駅・バス停を選んで出発地・目的地に設定できます。
              </p>
            {:else if navState.activeTab === "layers"}
              {#if navState.basemaps.length > 0}
                <div class="basemap-section">
                  <div class="small-text muted">背景地図</div>
                  <div class="basemap-chips" role="group" aria-label="背景地図">
                    {#each navState.basemaps as entry (entry.id)}
                      <button
                        type="button"
                        class={[
                          "chip small no-margin",
                          navState.activeBasemapId === entry.id
                            ? "primary"
                            : "border",
                        ]}
                        aria-pressed={navState.activeBasemapId === entry.id}
                        title={entry.attribution ?? entry.label}
                        onclick={() => setActiveBasemapId(entry.id)}
                      >
                        {entry.label}
                      </button>
                    {/each}
                  </div>
                </div>
              {/if}
              <MapLayerPanel
                layers={navState.layers}
                background={navState.background}
                onToggleLayer={setLayerVisible}
              />
            {:else if navState.activeTab === "desktop" && IS_TAURI}
              <DesktopSettingsCard section="all" />
            {/if}
          </div>
        </aside>
      {/if}
    </div>

    <div class="action-column">
      <div class="map-actions">
        <button
          type="button"
          class="small surface-container-high elevate action-btn"
          aria-label="最新の地図に更新"
          title="最新の地図に更新（現在の視点を保持）"
          disabled={navState.loading}
          onclick={() =>
            void loadCloudMap({ bustCache: true, preserveViewport: true })}
        >
          <i>refresh</i>
          <span class="l">最新の地図に更新</span>
        </button>
        <button
          type="button"
          class="small surface-container-high elevate action-btn"
          aria-label="全体を表示"
          title="全体を表示"
          onclick={fitAllVisibleLayers}
        >
          <i>fit_screen</i>
          <span class="l">全体を表示</span>
        </button>
      </div>

      {#if navState.routePlan}
        <MapNavHudBanner
          routePlan={navState.routePlan}
          progress={navState.routeProgress}
          travelMode={navState.travelMode}
          orientationMode={navState.orientationMode}
          rerouteNotice={navState.rerouteNotice}
          onToggleOrientation={toggleOrientationMode}
          onStopRoute={clearActiveRoute}
        />
      {/if}
    </div>
  </div>

  {#if navState.selectedHit}
    <div class="detail-overlay">
      <MapFeatureSheet
        hit={navState.selectedHit}
        showTechnicalMeta={false}
        onClose={() => (navState.selectedHit = null)}
        onSetRouteStart={(hit) => {
          assignRouteEndpointFromHit(hit, "start");
          navState.activeTab = "route";
          navState.drawerOpen = true;
        }}
        onSetRouteGoal={(hit) => {
          assignRouteEndpointFromHit(hit, "goal");
          navState.activeTab = "route";
          navState.drawerOpen = true;
        }}
      />
    </div>
  {/if}

  {#if navState.loading}
    <div class="status-chip surface-container-high elevate">
      <progress class="circle small"></progress>
      <span>地図を読込中…</span>
    </div>
  {/if}
</section>

<style>
  .map-stage {
    position: relative;
    inline-size: 100%;
    block-size: 100%;
    min-block-size: 0;
    overflow: hidden;
  }

  .map-stage > :global(.ank-map-canvas-host) {
    position: absolute;
    inset: 0;
    block-size: 100%;
    inline-size: 100%;
  }

  .map-stage > :global(.ank-map-canvas-host .ank-map-nav-controls) {
    inset-block-start: auto;
    inset-block-end: 0.9rem;
    inset-inline-end: 0.75rem;
    z-index: 4;
  }

  .map-stage > :global(.ank-map-canvas-host .ank-map-basemap-switcher) {
    inset-block-end: 2.75rem;
    inset-inline-start: 0.75rem;
    z-index: 4;
  }

  .map-overlay-top {
    position: absolute;
    inset-block-start: 0.75rem;
    inset-inline-start: 0.75rem;
    inset-inline-end: 0.75rem;
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
    z-index: 6;
    pointer-events: none;
  }

  .search-column {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    inline-size: min(370px, calc(100% - 0rem));
    max-inline-size: 100%;
    min-inline-size: 0;
  }

  .action-column {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 0.5rem;
    min-inline-size: 0;
    flex: 0 1 auto;
  }

  .map-actions {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    pointer-events: auto;
  }

  .action-btn {
    margin: 0;
    border: 1px solid var(--outline-variant);
  }

  .overlay-banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    pointer-events: auto;
  }

  .overlay-banner button {
    margin: 0;
    flex-shrink: 0;
  }

  .floating-drawer {
    display: flex;
    flex-direction: column;
    border-radius: 1rem;
    border: 1px solid var(--outline-variant);
    max-block-size: calc(100dvh - 13.5rem - var(--ank-safe-top, 0px));
    overflow: hidden;
    pointer-events: auto;
  }

  .drawer-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    padding: 0.55rem 0.55rem 0.55rem 0.9rem;
    border-block-end: 1px solid var(--outline-variant);
    flex-shrink: 0;
  }

  .drawer-header button {
    margin: 0;
  }

  .drawer-title {
    font-size: 0.95rem;
    font-weight: 600;
    margin: 0;
  }

  .drawer-body {
    display: flex;
    flex-direction: column;
    gap: 0.65rem;
    padding: 0.75rem;
    overflow-x: hidden;
    overflow-y: auto;
    min-block-size: 0;
  }

  .basemap-section {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }

  .basemap-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
  }

  .detail-overlay {
    position: absolute;
    inset-inline-start: 0.75rem;
    inset-block-end: 0.75rem;
    max-inline-size: min(360px, calc(100% - 4.75rem));
    max-block-size: 46%;
    overflow-y: auto;
    z-index: 7;
  }

  .status-chip {
    position: absolute;
    inset-block-end: 0.75rem;
    inset-inline-start: 50%;
    transform: translateX(-50%);
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.35rem 0.75rem;
    border-radius: 9999px;
    border: 1px solid var(--outline-variant);
    font-size: 0.82rem;
    z-index: 7;
  }

  .muted {
    opacity: 0.78;
  }

  @media (max-width: 759.98px) {
    .map-overlay-top {
      flex-direction: column;
      align-items: stretch;
      gap: 0.45rem;
      inset-block-start: 0.55rem;
      inset-inline-start: 0.55rem;
      inset-inline-end: 0.55rem;
    }

    .search-column {
      inline-size: 100%;
    }

    .action-column {
      align-items: flex-end;
    }

    .action-btn {
      block-size: 2.1rem;
      inline-size: 2.1rem;
      min-inline-size: 0;
      padding: 0;
      justify-content: center;
    }

    .floating-drawer {
      max-block-size: 48dvh;
    }

    .detail-overlay {
      inset-inline-start: 0.55rem;
      inset-block-end: 0.55rem;
      max-inline-size: calc(100% - 4.25rem);
    }

    .map-stage > :global(.ank-map-canvas-host .ank-map-nav-controls) {
      inset-block-end: 0.65rem;
      inset-inline-end: 0.55rem;
    }
  }
</style>
