<!-- 消費者向けインタラクティブ地図・レイヤー・経路探索・Tauri 連携ビュー -->
<script lang="ts">
  import { untrack } from "svelte";
  import {
    MapCanvas,
    MapFeatureSheet,
    MapLayerPanel,
    MapRoutePanel,
  } from "@ankred/toolkit-machirun/svelte";
  import { IS_TAURI } from "../core/platform.ts";
  import {
    assignRouteEndpointFromHit,
    clearActiveRoute,
    fitAllVisibleLayers,
    focusRouteStep,
    loadCloudMap,
    navState,
    runRouteSearch,
    setLayerVisible,
  } from "../states/navigatorState.svelte.ts";
  import DesktopSettingsCard from "./DesktopSettingsCard.svelte";

  let panelOpen = $state(true);
  let activePanelTab = $state<"layers" | "route" | "desktop">("layers");
  let lastAutoSearchPair = "";

  $effect(() => {
    const start = navState.routeStartId;
    const goal = navState.routeGoalId;
    if (!start || !goal) {
      lastAutoSearchPair = "";
      return;
    }
    const pair = `${start}\0${goal}`;
    if (pair === lastAutoSearchPair) return;
    lastAutoSearchPair = pair;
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

      {#if activePanelTab === "layers"}
        <MapLayerPanel
          layers={navState.layers}
          background={navState.background}
          bind:searchQuery={navState.layerSearchQuery}
          showAdvancedControls={false}
          onToggleLayer={setLayerVisible}
        />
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
          地図上の施設やバス停を選んで出発地・目的地に設定できます。
        </p>
      {:else if IS_TAURI}
        <DesktopSettingsCard />
      {/if}
    </aside>
  {/if}

  <section class="map-stage surface-container-low">
    <div class="map-topbar">
      <button
        type="button"
        class="small surface-container-high panel-toggle-btn"
        aria-label={panelOpen ? "パネルを隠す" : "パネルを表示"}
        onclick={() => (panelOpen = !panelOpen)}
      >
        <i>{panelOpen ? "left_panel_close" : "left_panel_open"}</i>
        <span>{panelOpen ? "パネルを閉じる" : "メニュー"}</span>
      </button>

      <div class="topbar-actions">
        <button
          type="button"
          class="small surface-container-high"
          disabled={navState.loading}
          onclick={() => void loadCloudMap()}
        >
          <i>refresh</i>
          <span>最新の地図に更新</span>
        </button>
        <button
          type="button"
          class="small surface-container-high"
          onclick={fitAllVisibleLayers}
        >
          <i>fit_screen</i>
          <span>全体を表示</span>
        </button>
      </div>
    </div>

    <MapCanvas
      layers={navState.layers}
      background={{ kind: "none" }}
      coordinateTransform={navState.coordinateTransform}
      bind:center={navState.mapCenter}
      bind:zoom={navState.mapZoom}
      selectedFeature={navState.selectedHit?.feature ?? null}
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
    block-size: calc(100dvh - 5.5rem);
    min-block-size: 440px;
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

  .map-topbar {
    position: absolute;
    top: 0.75rem;
    left: 0.75rem;
    right: 0.75rem;
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 0.4rem;
    z-index: 5;
    pointer-events: none;
  }

  .map-topbar button {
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
</style>
