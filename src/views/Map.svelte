<!-- Google マップ型検索駆動 UI・マルチモーダルライブナビ・Tauri 連携ビュー -->
<script lang="ts">
  import { untrack } from "svelte";
  import {
    MapCanvas,
    MapFeatureSheet,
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
    fitAllVisibleLayers,
    focusRouteStep,
    focusSearchResult,
    loadCloudMap,
    navState,
    runRouteSearch,
    setTravelMode,
    syncSearchReferencePoint,
    toggleCategoryChip,
    toggleOrientationMode,
  } from "../states/navigatorState.svelte.ts";
  import DesktopSettingsCard from "./DesktopSettingsCard.svelte";
  import MapNavHudBanner from "./MapNavHudBanner.svelte";
  import MapSearchPanel from "./MapSearchPanel.svelte";

  let panelOpen = $state(true);
  let activePanelTab = $state<"search" | "route" | "desktop">("search");
  let lastAutoSearchKey = "";

  const searchResults = $derived(computePlaceSearchResults());
  const highlightedResults = $derived(
    computeHighlightedSearchResults(searchResults),
  );
  const hasCurrentPosition = $derived(navState.currentPosition !== null);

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

<div class={["map-layout", !panelOpen && "panel-collapsed"]}>
  {#if panelOpen}
    <aside class="panel-column">
      <div class="panel-tabs" role="tablist" aria-label="マップ操作パネル切替">
        <button
          type="button"
          class={[
            "small max",
            activePanelTab === "search" ? "primary" : "border",
          ]}
          onclick={() => (activePanelTab = "search")}
        >
          <i>search</i>
          <span>検索</span>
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
        <div class="error-container padding round small-text error-box">
          <span>{navState.errorMessage}</span>
          <button
            type="button"
            class="small border"
            disabled={navState.loading}
            onclick={() => void loadCloudMap()}
          >
            <i>refresh</i>
            <span>再試行</span>
          </button>
        </div>
      {/if}

      {#if navState.noticeMessage}
        <div class="surface-container-high padding round small-text">
          {navState.noticeMessage}
        </div>
      {/if}

      {#if activePanelTab === "search"}
        <MapSearchPanel
          bind:query={navState.placeSearchQuery}
          activeChipId={navState.activeCategoryChipId}
          results={searchResults}
          onToggleChip={toggleCategoryChip}
          onClearSearch={clearPlaceSearch}
          onSelectResult={focusSearchResult}
        />
      {:else if activePanelTab === "route"}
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
        <p class="small-text muted no-margin padding-inline">
          地図上の建物・施設・バス停を選んで出発地・目的地に設定できます。
        </p>
      {:else if IS_TAURI}
        <DesktopSettingsCard />
      {/if}
    </aside>
  {/if}

  <section class="map-stage surface-container-low">
    <div class="map-topbar">
      <div class="topbar-row">
        <button
          type="button"
          class="small surface-container-high panel-toggle-btn"
          aria-label={panelOpen ? "パネルを隠す" : "パネルを表示"}
          onclick={() => (panelOpen = !panelOpen)}
        >
          <i>{panelOpen ? "left_panel_close" : "left_panel_open"}</i>
          <span>{panelOpen ? "閉じる" : "検索・経路"}</span>
        </button>

        <div class="topbar-actions">
          <button
            type="button"
            class="small surface-container-high"
            aria-label="最新の地図に更新"
            title="最新の地図に更新"
            disabled={navState.loading}
            onclick={() => void loadCloudMap({ bustCache: true })}
          >
            <i>refresh</i>
            <span class="m l">最新の地図に更新</span>
          </button>
          <button
            type="button"
            class="small surface-container-high"
            aria-label="全体を表示"
            title="全体を表示"
            onclick={fitAllVisibleLayers}
          >
            <i>fit_screen</i>
            <span class="m l">全体を表示</span>
          </button>
        </div>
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

    <MapCanvas
      layers={navState.layers}
      background={{ kind: "none" }}
      coordinateTransform={navState.coordinateTransform}
      bind:center={navState.mapCenter}
      bind:zoom={navState.mapZoom}
      bind:bearingDeg={navState.mapBearingDeg}
      bind:orientationMode={navState.orientationMode}
      bind:followPosition={navState.followPosition}
      selectedFeature={navState.selectedHit?.feature ?? null}
      highlightedFeatures={highlightedResults}
      allowHiddenPoiSelect={true}
      showNavigationControls={true}
      routePlan={navState.routePlan}
      position={navState.currentPosition}
      onSelectFeature={(hit) => (navState.selectedHit = hit)}
      ariaLabel="町林市インタラクティブ地図"
    />

    {#if navState.selectedHit}
      <div class="detail-overlay">
        <MapFeatureSheet
          hit={navState.selectedHit}
          showTechnicalMeta={false}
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
        <span>地図を読込中…</span>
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
    max-block-size: calc(100dvh - 5.5rem - var(--ank-safe-top, 0px));
    overflow-x: hidden;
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

  .error-box {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 0.5rem;
  }

  .map-stage {
    position: relative;
    min-inline-size: 0;
    inline-size: 100%;
    block-size: calc(100dvh - 5.5rem - var(--ank-safe-top, 0px));
    min-block-size: 400px;
    border-radius: 1rem;
    overflow: hidden;
    border: 1px solid var(--outline-variant);
  }

  .map-stage > :global(.ank-map-canvas-host) {
    position: absolute;
    inset: 0;
    block-size: 100%;
    inline-size: 100%;
  }

  .map-stage > :global(.ank-map-canvas-host .ank-map-nav-controls) {
    inset-block-start: auto;
    inset-block-end: 0.75rem;
    inset-inline-end: 0.75rem;
    z-index: 4;
  }

  .map-topbar {
    position: absolute;
    top: 0.75rem;
    left: 0.75rem;
    right: 0.75rem;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    z-index: 5;
    pointer-events: none;
  }

  .topbar-row {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 0.4rem;
  }

  .topbar-row button {
    margin: 0;
    pointer-events: auto;
  }

  .topbar-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    margin-inline-start: auto;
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
    bottom: 0.75rem;
    right: 0.75rem;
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
      max-block-size: 42dvh;
      overflow-y: auto;
    }

    .map-stage {
      order: -1;
      block-size: 54dvh;
      min-block-size: 340px;
    }
  }

  @media (max-width: 450px) {
    .detail-overlay {
      max-inline-size: calc(100% - 4.25rem);
    }
  }
</style>
