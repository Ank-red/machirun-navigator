<!-- Google マップ風全面キャンバス＋フローティング検索窓＋開閉式操作シート＋境界・視点保持ビュー -->
<script lang="ts">
  import type {
    RouteGuidanceManeuver,
    TravelMode,
  } from "@ankred/toolkit-machirun";
  import { resolveCategorySpec } from "@ankred/toolkit-machirun/layers";
  import {
    formatDistanceM,
    formatDurationSec,
  } from "@ankred/toolkit-machirun/routing";
  import { MapCanvas } from "@ankred/toolkit-machirun/svelte";
  import type { SegmentedItem, SelectOption } from "aquarim";
  import {
    Badge,
    Button,
    Card,
    Checkbox,
    Chip,
    Icon,
    IconButton,
    Progress,
    SearchInput,
    SegmentedButton,
    Select,
    Toolbar,
  } from "aquarim/svelte";
  import { untrack } from "svelte";
  import { IS_TAURI } from "../core/platform.ts";
  import { CURRENT_POSITION_ENDPOINT_ID } from "../core/routingAdapter.ts";
  import { mapState } from "../states/mapState.svelte.ts";
  import { loadNavigatorMap, routeState } from "../states/routeState.svelte.ts";
  import { searchState } from "../states/searchState.svelte.ts";
  import { uiState } from "../states/uiState.svelte.ts";
  import DesktopSettingsCard from "./DesktopSettingsCard.svelte";
  import MapNavHudBanner from "./MapNavHudBanner.svelte";
  import MapSearchPanel from "./MapSearchPanel.svelte";

  type MapCanvasHandle = {
    readonly fitToBounds: (
      bounds: typeof mapState.maxBounds,
      paddingPx?: number,
    ) => void;
  };

  const TRAVEL_MODE_ITEMS: readonly SegmentedItem<TravelMode>[] = [
    { value: "driving", label: "自動車", icon: "directions_car" },
    { value: "transit", label: "交通機関", icon: "directions_bus" },
    { value: "walking", label: "徒歩", icon: "directions_walk" },
  ];

  const MANEUVER_ICONS: Record<RouteGuidanceManeuver, string> = {
    depart: "trip_origin",
    straight: "straight",
    "slight-right": "turn_slight_right",
    right: "turn_right",
    "sharp-right": "turn_sharp_right",
    uturn: "u_turn_right",
    "sharp-left": "turn_sharp_left",
    left: "turn_left",
    "slight-left": "turn_slight_left",
    "board-transit": "directions_bus",
    "alight-transit": "hail",
    "transfer-transit": "transfer_within_a_station",
    arrive: "flag",
  };

  const RESERVED_FEATURE_KEYS = new Set([
    "name",
    "Name",
    "StoreName",
    "BusStopName",
    "RouteName",
    "SpotName",
    "JinjaName",
    "StationName",
    "SchoolName",
    "HospitalName",
    "PostOfficeName",
    "FieldName",
    "description",
    "category",
    "color",
    "routeColor",
    "routeId",
    "strokeWidth",
    "icon",
    "tags",
    "id",
    "fid",
    "layerId",
    "oneWay",
    "widthM",
    "featureKind",
    "targetCategory",
    "source",
    "sourceLayerId",
    "classificationLocked",
    "allowedModes",
    "isTunnel",
    "supportCount",
  ]);

  const FEATURE_PROP_LABELS: Record<string, string> = {
    targetFeatureName: "対象施設",
    sampleCount: "観測数",
    confidence: "信頼度",
    routeName: "路線",
    stopOrder: "停留所順",
    StationNo: "停留所・駅番号",
    Type: "種別",
    PostOfficeType: "局種別",
    Explanation: "案内",
    Information: "案内",
    Aircraft: "駐機数",
    Vehicle: "配備車両",
    VehicleLocated: "配備車両",
    speedLimitKmh: "制限速度",
    structure: "構造",
    roadClass: "道路種別",
  };

  let mapCanvasRef = $state<MapCanvasHandle | undefined>(undefined);
  let layerFilterQuery = $state("");

  const hasCurrentPosition = $derived(routeState.currentPosition !== null);
  const activeRoutePlan = $derived(routeState.plan);
  const activeRouteProgress = $derived(routeState.progress);
  const selectedHit = $derived(searchState.selectedHit);

  const activeDrawerTitle = $derived.by(() => {
    switch (uiState.activeTab) {
      case "explore":
        return "";
      case "route":
        return "経路案内";
      case "layers":
        return "レイヤー・背景";
      case "desktop":
        return "連携・VR オーバーレイ";
    }
  });

  const routeEndpointOptions = $derived.by<readonly SelectOption<string>[]>(
    () => {
      const list: SelectOption<string>[] = [];
      if (hasCurrentPosition) {
        list.push({
          value: CURRENT_POSITION_ENDPOINT_ID,
          label: "現在地",
          icon: "my_location",
        });
      }
      for (const ep of routeState.endpoints) {
        const spec = resolveCategorySpec(ep.category);
        list.push({
          value: ep.id,
          label: ep.label,
          description: spec.label,
          icon: spec.icon,
        });
      }
      return list;
    },
  );

  const canSearchRoute = $derived(
    routeState.startId.trim().length > 0 &&
      routeState.goalId.trim().length > 0 &&
      routeState.startId !== routeState.goalId,
  );

  const filteredLayers = $derived.by(() => {
    const q = layerFilterQuery.trim().toLowerCase();
    if (!q) return mapState.layers;
    return mapState.layers.filter((layer) =>
      layer.entry.name.toLowerCase().includes(q),
    );
  });

  const selectedFeatureTitle = $derived.by(() => {
    if (!selectedHit) return "";
    const props = selectedHit.feature.properties;
    for (const key of [
      "name",
      "StoreName",
      "BusStopName",
      "RouteName",
      "SpotName",
      "StationName",
      "SchoolName",
      "HospitalName",
      "PostOfficeName",
      "JinjaName",
      "FieldName",
      "Name",
    ]) {
      const candidate = props[key];
      if (typeof candidate === "string" && candidate.trim().length > 0) {
        return candidate.trim();
      }
    }
    return String(
      selectedHit.feature.id ??
        selectedHit.feature.properties.id ??
        "名称未設定の地物",
    );
  });

  const selectedFeatureSpec = $derived(
    resolveCategorySpec(selectedHit?.feature.properties.category),
  );

  const selectedFeatureEntries = $derived.by(() => {
    if (!selectedHit) {
      return [] as Array<{ key: string; label: string; value: string }>;
    }
    const title = selectedFeatureTitle;
    return Object.entries(selectedHit.feature.properties)
      .filter(
        ([key, value]) =>
          !RESERVED_FEATURE_KEYS.has(key) &&
          value !== undefined &&
          value !== null &&
          value !== "" &&
          formatFeaturePropValue(key, value).trim() !== title,
      )
      .map(([key, value]) => ({
        key,
        label: FEATURE_PROP_LABELS[key] ?? key,
        value: formatFeaturePropValue(key, value),
      }));
  });

  // 初回ロード完了時のみ fitToBounds を 1 回だけ適用し、更新ボタン押下時は視点を保持する
  $effect(() => {
    const canvas = mapCanvasRef;
    void mapState.layers;
    if (!canvas) return;
    untrack(() => {
      const pendingBounds = mapState.consumeInitialFitBounds();
      if (pendingBounds) {
        canvas.fitToBounds(pendingBounds, 28);
      }
    });
  });

  function formatFeaturePropValue(key: string, value: unknown): string {
    if (
      key === "confidence" &&
      typeof value === "number" &&
      Number.isFinite(value) &&
      value >= 0 &&
      value <= 1
    ) {
      return `${Math.round(value * 100)}%`;
    }
    if (
      key === "speedLimitKmh" &&
      typeof value === "number" &&
      Number.isFinite(value)
    ) {
      return `${Math.round(value)} km/h`;
    }
    if (
      (key === "Vehicle" || key === "VehicleLocated") &&
      typeof value === "string" &&
      value.toLowerCase() === "located"
    ) {
      return "あり";
    }
    if (typeof value === "string") return value;
    if (
      typeof value === "number" ||
      typeof value === "boolean" ||
      typeof value === "bigint"
    ) {
      return String(value);
    }
    return JSON.stringify(value) ?? "";
  }

  function resolveTravelModeIcon(mode: TravelMode): string {
    if (mode === "transit") return "directions_bus";
    if (mode === "walking") return "directions_walk";
    return "directions_car";
  }

  function handleTravelModeChange(val: string): void {
    if (val === "driving" || val === "transit" || val === "walking") {
      routeState.setTravelMode(val);
    }
  }

  function recenterOnCurrentPosition(): void {
    const pos = routeState.currentPosition;
    if (!pos) return;
    mapState.followPosition = true;
  }

  function reloadLatestMap(): void {
    void loadNavigatorMap({
      bustCache: true,
      preserveViewport: true,
      activeCategoryChipId: searchState.activeChipId,
    });
  }
</script>

<section class="map-stage">
  <MapCanvas
    bind:this={mapCanvasRef}
    layers={mapState.layers}
    background={mapState.background}
    basemaps={mapState.basemaps}
    activeBasemapId={mapState.activeBasemapId}
    onBasemapChange={(id) => mapState.setActiveBasemapId(id)}
    showBasemapSwitcher={false}
    showNavigationControls={false}
    coordinateTransform={mapState.coordinateTransform}
    bind:center={mapState.center}
    bind:zoom={mapState.zoom}
    bind:bearingDeg={mapState.bearingDeg}
    bind:orientationMode={mapState.orientationMode}
    bind:followPosition={mapState.followPosition}
    maxBounds={mapState.maxBounds}
    selectedFeature={searchState.selectedHit?.feature ?? null}
    highlightedFeatures={searchState.highlighted}
    allowHiddenPoiSelect={true}
    routePlan={routeState.plan}
    position={routeState.currentPosition}
    onSelectFeature={(hit) => {
      searchState.selectMapHit(hit);
      if (searchState.selectedHit && uiState.drawerOpen) {
        uiState.closeDrawer();
      }
    }}
    ariaLabel="町林市インタラクティブ地図"
  />

  <div class="map-overlay-top">
    <div class="search-column">
      <MapSearchPanel
        bind:query={searchState.query}
        bind:resultsCollapsed={searchState.resultsCollapsed}
        activeChipId={searchState.activeChipId}
        results={searchState.results}
        onToggleChip={(chipId) => searchState.toggleCategoryChip(chipId)}
        onClearSearch={() => searchState.clear()}
        onSelectResult={(result) => {
          if (uiState.drawerOpen) {
            uiState.closeDrawer();
          }
          searchState.focusResult(result);
        }}
      />

      {#if mapState.errorMessage}
        <div class="overlay-banner is-error">
          <span>{mapState.errorMessage}</span>
          <Button
            variant="outlined"
            size="sm"
            icon="refresh"
            disabled={mapState.loading}
            onclick={reloadLatestMap}
          >
            再試行
          </Button>
        </div>
      {/if}

      {#if mapState.noticeMessage}
        <div class="overlay-banner">
          <span>{mapState.noticeMessage}</span>
          <IconButton
            icon="close"
            size="sm"
            ariaLabel="通知を閉じる"
            onclick={() => (mapState.noticeMessage = "")}
          />
        </div>
      {/if}

      {#if uiState.drawerOpen && uiState.activeTab !== "explore"}
        <aside class="floating-drawer" aria-label={activeDrawerTitle}>
          <header class="drawer-header">
            <h2 class="drawer-title">{activeDrawerTitle}</h2>
            <IconButton
              icon="close"
              size="sm"
              ariaLabel="パネルを閉じる"
              onclick={() => uiState.closeDrawer()}
            />
          </header>

          <div class="drawer-body">
            {#if uiState.activeTab === "route"}
              <div class="aq-stack aq-gap-3">
                <SegmentedButton
                  value={routeState.travelMode}
                  options={TRAVEL_MODE_ITEMS}
                  ariaLabel="移動手段"
                  size="sm"
                  onchange={handleTravelModeChange}
                />

                <Select
                  bind:value={routeState.startId}
                  options={routeEndpointOptions}
                  searchable={routeEndpointOptions.length > 8}
                  searchPlaceholder="スポット名で絞り込み..."
                  placeholder="出発地を選択"
                  label="出発地"
                  full
                />

                <Select
                  bind:value={routeState.goalId}
                  options={routeEndpointOptions}
                  searchable={routeEndpointOptions.length > 8}
                  searchPlaceholder="スポット名で絞り込み..."
                  placeholder="目的地を選択"
                  label="目的地"
                  full
                />

                <div class="aq-cluster">
                  <Button
                    variant="filled"
                    size="sm"
                    icon="directions"
                    disabled={!canSearchRoute}
                    onclick={() =>
                      routeState.search(routeState.startId, routeState.goalId)}
                  >
                    経路を検索
                  </Button>
                  {#if activeRoutePlan}
                    <Button
                      variant="outlined"
                      size="sm"
                      icon="clear"
                      onclick={() => routeState.clear()}
                    >
                      クリア
                    </Button>
                  {/if}
                </div>

                {#if activeRoutePlan}
                  <div class="aq-cluster">
                    <Badge
                      value={formatDistanceM(activeRoutePlan.totalDistanceM)}
                      tone="primary"
                    />
                    {#if activeRoutePlan.estimatedDurationSec !== undefined}
                      <Badge
                        value={formatDurationSec(
                          activeRoutePlan.estimatedDurationSec,
                        )}
                        tone="secondary"
                      />
                    {/if}
                    {#if activeRouteProgress?.isOffRoute}
                      <Badge
                        value={`ルート逸脱 (${formatDistanceM(activeRouteProgress.deviationM)})`}
                        tone="error"
                      />
                    {:else if activeRouteProgress?.isArrived}
                      <Badge value="目的地付近" tone="success" />
                    {:else if activeRouteProgress}
                      <Badge
                        value={`残り ${formatDistanceM(activeRouteProgress.remainingDistanceM)}`}
                        tone="neutral"
                      />
                    {/if}
                  </div>

                  {#if activeRoutePlan.legs && activeRoutePlan.legs.length > 1}
                    <div class="aq-cluster">
                      {#each activeRoutePlan.legs as leg, idx (idx)}
                        <Chip
                          icon={resolveTravelModeIcon(leg.mode)}
                          label={leg.mode === "transit"
                            ? (leg.lineName ?? "路線")
                            : formatDistanceM(leg.distanceM)}
                        />
                      {/each}
                    </div>
                  {/if}

                  {#if activeRoutePlan.steps.length > 0}
                    <ul class="step-list">
                      {#each activeRoutePlan.steps as step (step.index)}
                        <li>
                          <button
                            type="button"
                            class={activeRouteProgress?.nextStepIndex ===
                            step.index
                              ? "step-btn is-next"
                              : "step-btn"}
                            onclick={() => routeState.focusStep(step)}
                          >
                            <Icon
                              name={MANEUVER_ICONS[step.maneuver]}
                              size="1.1rem"
                            />
                            <span class="step-body">
                              {#if step.transitLineName}
                                <Badge
                                  value={step.transitLineName}
                                  tone="tertiary"
                                />
                              {/if}
                              <span>{step.instruction}</span>
                            </span>
                          </button>
                        </li>
                      {/each}
                    </ul>
                  {/if}
                {/if}

                <p class="aq-muted helper-note">
                  地図上の建物・施設・駅・バス停を選んで出発地・目的地に設定できます。
                </p>
              </div>
            {:else if uiState.activeTab === "layers"}
              <div class="aq-stack aq-gap-3">
                {#if mapState.basemaps.length > 0}
                  <div class="aq-stack aq-gap-1">
                    <span class="aq-muted section-caption">背景地図</span>
                    <div class="aq-cluster" role="group" aria-label="背景地図">
                      {#each mapState.basemaps as entry (entry.id)}
                        <Chip
                          label={entry.label}
                          selected={mapState.activeBasemapId === entry.id}
                          onclick={() => mapState.setActiveBasemapId(entry.id)}
                        />
                      {/each}
                    </div>
                  </div>
                {/if}

                {#if mapState.layers.length > 5}
                  <SearchInput
                    bind:value={layerFilterQuery}
                    ariaLabel="レイヤー名で絞り込み"
                    placeholder="レイヤー名で絞り込み..."
                  />
                {/if}

                <div class="layer-list">
                  {#each filteredLayers as layer (layer.entry.id)}
                    <div class="layer-row">
                      <Checkbox
                        checked={layer.visible}
                        label={layer.entry.name}
                        onchange={(checked) =>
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
            {:else if uiState.activeTab === "desktop" && IS_TAURI}
              <DesktopSettingsCard section="all" />
            {/if}
          </div>
        </aside>
      {/if}
    </div>

    <div class="action-column">
      <div class="map-actions">
        <Button
          variant="elevated"
          size="sm"
          icon="refresh"
          disabled={mapState.loading}
          ariaLabel="最新の地図に更新"
          title="最新の地図に更新（現在の視点を保持）"
          onclick={reloadLatestMap}
        >
          <span class="action-label">最新の地図に更新</span>
        </Button>
        <Button
          variant="elevated"
          size="sm"
          icon="fit_screen"
          ariaLabel="全体を表示"
          title="全体を表示"
          onclick={() => mapState.fitAllVisibleLayers()}
        >
          <span class="action-label">全体を表示</span>
        </Button>
      </div>

      {#if activeRoutePlan}
        <MapNavHudBanner
          routePlan={activeRoutePlan}
          progress={routeState.progress}
          travelMode={routeState.travelMode}
          orientationMode={mapState.orientationMode}
          rerouteNotice={routeState.rerouteNotice}
          onToggleOrientation={() =>
            mapState.toggleOrientationMode(routeState.currentPosition)}
          onStopRoute={() => routeState.clear()}
        />
      {/if}
    </div>
  </div>

  {#if mapState.basemaps.length > 1 && !selectedHit}
    <div class="basemap-hud">
      <Toolbar ariaLabel="背景地図切替">
        {#each mapState.basemaps as entry (entry.id)}
          <Button
            variant={entry.id === mapState.activeBasemapId ? "filled" : "text"}
            size="sm"
            pressed={entry.id === mapState.activeBasemapId}
            title={entry.attribution ?? entry.label}
            onclick={() => mapState.setActiveBasemapId(entry.id)}
          >
            {entry.label}
          </Button>
        {/each}
      </Toolbar>
    </div>
  {/if}

  <nav class="canvas-nav-controls" aria-label="地図操作コントロール">
    <IconButton
      variant={mapState.orientationMode === "heading-up"
        ? "filled"
        : "elevated"}
      size="sm"
      icon="explore"
      pressed={mapState.orientationMode === "heading-up"}
      ariaLabel={mapState.orientationMode === "heading-up"
        ? "北向き固定へ切替"
        : "進行方向追従へ切替"}
      title={mapState.orientationMode === "heading-up"
        ? "進行方向上向き"
        : "北上向き"}
      onclick={() => mapState.toggleOrientationMode(routeState.currentPosition)}
    />

    {#if hasCurrentPosition}
      <IconButton
        variant={mapState.followPosition ? "filled" : "elevated"}
        size="sm"
        icon="my_location"
        pressed={mapState.followPosition}
        ariaLabel="現在地へ戻って追従"
        title="現在地へ追従"
        onclick={recenterOnCurrentPosition}
      />
    {/if}
  </nav>

  {#if selectedHit}
    <div class="detail-overlay">
      <Card
        variant="elevated"
        title={selectedFeatureTitle}
        icon={selectedFeatureSpec.icon}
      >
        {#snippet headerActions()}
          <IconButton
            icon="close"
            size="sm"
            ariaLabel="閉じる"
            onclick={() => (searchState.selectedHit = null)}
          />
        {/snippet}

        <div class="aq-stack aq-gap-3">
          <div class="aq-cluster">
            <Badge value={selectedFeatureSpec.label} tone="secondary" />
            {#if Array.isArray(selectedHit.feature.properties.tags)}
              {#each selectedHit.feature.properties.tags as tag (tag)}
                <Chip label={String(tag)} />
              {/each}
            {/if}
          </div>

          {#if typeof selectedHit.feature.properties.description === "string" && selectedHit.feature.properties.description.trim()}
            <p class="feature-desc">
              {selectedHit.feature.properties.description}
            </p>
          {/if}

          {#if selectedFeatureEntries.length > 0}
            <dl class="feature-props">
              {#each selectedFeatureEntries as row (row.key)}
                <div class="feature-prop-row">
                  <dt class="aq-muted">{row.label}</dt>
                  <dd>{row.value}</dd>
                </div>
              {/each}
            </dl>
          {/if}

          <div class="aq-cluster">
            <Button
              variant="outlined"
              size="sm"
              icon="trip_origin"
              onclick={() => {
                if (routeState.assignFromHit(selectedHit, "start")) {
                  searchState.selectedHit = null;
                  searchState.resultsCollapsed = true;
                  uiState.activeTab = "route";
                  uiState.drawerOpen = true;
                }
              }}
            >
              出発地に指定
            </Button>
            <Button
              variant="filled"
              size="sm"
              icon="flag"
              onclick={() => {
                if (routeState.assignFromHit(selectedHit, "goal")) {
                  searchState.selectedHit = null;
                  searchState.resultsCollapsed = true;
                  uiState.activeTab = "route";
                  uiState.drawerOpen = true;
                }
              }}
            >
              目的地に指定
            </Button>
          </div>
        </div>
      </Card>
    </div>
  {/if}

  {#if mapState.loading}
    <div class="status-chip">
      <Progress variant="ring" size="1.15rem" ariaLabel="地図読み込み中" />
      <span>地図を読込中…</span>
    </div>
  {/if}
</section>

<style>
  .action-column {
    display: flex;
    flex: 0 1 auto;
    flex-direction: column;
    align-items: flex-end;
    gap: 0.5rem;
    min-inline-size: 0;
  }

  .basemap-hud {
    position: absolute;
    inset-block-end: 0.85rem;
    inset-inline-start: 0.75rem;
    z-index: 15;
    padding: 0.25rem 0.4rem;
    background-color: color-mix(
      in srgb,
      var(--surface-container) 92%,
      transparent
    );
    border: 1px solid var(--outline-variant);
    border-radius: var(--aq-radius-md);
    box-shadow: var(--aq-shadow-1);
    backdrop-filter: blur(8px);
  }

  .canvas-nav-controls {
    position: absolute;
    inset-block-end: 0.9rem;
    inset-inline-end: 0.75rem;
    z-index: 15;
    display: flex;
    flex-direction: column;
    gap: 0.45rem;
  }

  .detail-overlay {
    position: absolute;
    inset-block-end: 0.75rem;
    inset-inline-start: 0.75rem;
    z-index: 22;
    max-inline-size: min(360px, calc(100% - 4.75rem));
    max-block-size: 46%;
    overflow-y: auto;
  }

  .drawer-body {
    display: flex;
    flex-direction: column;
    gap: 0.65rem;
    min-block-size: 0;
    padding: 0.75rem;
    overflow-x: hidden;
    overflow-y: auto;
  }

  .drawer-header {
    display: flex;
    flex-shrink: 0;
    justify-content: space-between;
    align-items: center;
    gap: 0.5rem;
    padding: 0.55rem 0.55rem 0.55rem 0.9rem;
    border-block-end: 1px solid var(--outline-variant);
  }

  .drawer-title {
    margin: 0;
    font-size: 0.95rem;
    font-weight: 600;
  }

  .feature-desc {
    margin: 0;
    font-size: 0.84rem;
    line-height: 1.5;
  }

  .feature-prop-row {
    display: flex;
    justify-content: space-between;
    gap: var(--aq-space-2);
    padding-block: 0.2rem;
    font-size: 0.8rem;
    border-block-end: 1px solid var(--outline-variant);
  }

  .feature-prop-row dd {
    margin: 0;
    font-weight: 500;
    text-align: end;
  }

  .feature-props {
    margin: 0;
  }

  .floating-drawer {
    display: flex;
    flex: 0 1 auto;
    flex-direction: column;
    min-block-size: 0;
    max-block-size: calc(100dvh - 13.5rem);
    overflow: hidden;
    background-color: var(--surface-container-high);
    border: 1px solid var(--outline-variant);
    border-radius: 1rem;
    box-shadow: var(--aq-shadow-2);
    pointer-events: auto;
  }

  .helper-note {
    margin: 0;
    font-size: 0.78rem;
  }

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

  .map-actions {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    pointer-events: auto;
  }

  .map-overlay-top {
    position: absolute;
    inset-block-start: 0.75rem;
    inset-inline-start: 0.75rem;
    inset-inline-end: 0.75rem;
    z-index: 20;
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 0.75rem;
    pointer-events: none;
  }

  .map-stage {
    position: relative;
    inline-size: 100%;
    block-size: 100%;
    min-block-size: 0;
    overflow: hidden;
    background-color: var(--surface-container-low);
  }

  .map-stage > :global(.ank-map-canvas-host) {
    position: absolute;
    inset: 0;
    inline-size: 100%;
    block-size: 100%;
  }

  .overlay-banner {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 0.5rem;
    padding: 0.5rem 0.75rem;
    font-size: 0.82rem;
    background-color: var(--surface-container-high);
    border: 1px solid var(--outline-variant);
    border-radius: var(--aq-radius-md);
    box-shadow: var(--aq-shadow-2);
    pointer-events: auto;
  }

  .overlay-banner.is-error {
    color: var(--on-error-container);
    background-color: var(--error-container);
    border-color: var(--error);
  }

  .search-column {
    display: flex;
    flex: 0 1 auto;
    flex-direction: column;
    gap: 0.5rem;
    inline-size: min(370px, 100%);
    min-inline-size: 0;
    max-inline-size: 100%;
    min-block-size: 0;
    max-block-size: 100%;
  }

  .section-caption {
    font-size: 0.78rem;
  }

  .status-chip {
    position: absolute;
    inset-block-end: 0.75rem;
    inset-inline-start: 50%;
    z-index: 25;
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.35rem 0.75rem;
    font-size: 0.82rem;
    background-color: var(--surface-container-high);
    border: 1px solid var(--outline-variant);
    border-radius: var(--aq-radius-full);
    box-shadow: var(--aq-shadow-2);
    transform: translateX(-50%);
  }

  .step-body {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem;
    min-inline-size: 0;
    font-size: 0.82rem;
  }

  .step-btn {
    display: flex;
    align-items: center;
    gap: var(--aq-space-2);
    inline-size: 100%;
    padding: 0.45rem 0.6rem;
    font: inherit;
    text-align: start;
    color: var(--on-surface);
    background: transparent;
    border: 0;
    border-block-end: 1px solid var(--outline-variant);
    cursor: pointer;
  }

  .step-btn:hover {
    background-color: var(--surface-container-highest);
  }

  .step-btn.is-next {
    color: var(--on-primary-container);
    background-color: var(--primary-container);
  }

  .step-list {
    max-block-size: 13rem;
    margin: 0;
    padding: 0;
    overflow-y: auto;
    list-style: none;
    border: 1px solid var(--outline-variant);
    border-radius: var(--aq-radius-sm);
  }

  @media (max-width: 759.98px) {
    .action-column {
      flex-shrink: 0;
      align-items: stretch;
    }

    .action-column > :global(.nav-hud) {
      order: -1;
    }

    .action-label {
      display: none;
    }

    .canvas-nav-controls {
      inset-block-end: 0.65rem;
      inset-inline-end: 0.55rem;
    }

    .detail-overlay {
      inset-block-end: 0.55rem;
      inset-inline-start: 0.55rem;
      max-inline-size: calc(100% - 4.25rem);
    }

    .floating-drawer {
      max-block-size: 46dvh;
    }

    .map-actions {
      align-self: flex-end;
    }

    .map-actions :global(.aq-btn) {
      inline-size: var(--aq-control-min-h-sm);
      padding-inline: 0;
    }

    .map-actions :global(.aq-btn-label) {
      display: none;
    }

    .map-overlay-top {
      inset-block-start: 0.55rem;
      inset-block-end: 0.55rem;
      inset-inline-start: 0.55rem;
      inset-inline-end: 0.55rem;
      flex-direction: column;
      justify-content: flex-start;
      align-items: stretch;
      gap: 0.45rem;
    }

    .search-column {
      inline-size: 100%;
    }
  }
</style>
