<!-- aquarim TectStage ベースの全面地図キャンバス＋フローティング検索・操作パネル＋HUD 操作ビュー -->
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
    Callout,
    Card,
    Checkbox,
    Chip,
    Icon,
    Progress,
    SegmentedButton,
    Select,
    TectStage,
    TextInput,
    Toolbar,
    Tooltip,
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

  let { id }: { id?: string } = $props();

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

  const activeDrawerIcon = $derived.by(() => {
    switch (uiState.activeTab) {
      case "explore":
        return "explore";
      case "route":
        return "route";
      case "layers":
        return "layers";
      case "desktop":
        return "settings_input_antenna";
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

  // mapState.noticeMessage の変化を aquarim ToastRegion へ通知する
  $effect(() => {
    const msg = mapState.noticeMessage;
    if (!msg) return;
    untrack(() => {
      uiState.notify(msg, "info");
      mapState.noticeMessage = "";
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

<div {id} class="map-view-host">
  <TectStage ariaLabel="町林市インタラクティブ地図ステージ">
    {#snippet stage()}
      <MapCanvas
        bind:this={mapCanvasRef}
        layers={mapState.layers}
        background={mapState.background}
        basemaps={mapState.basemaps}
        activeBasemapId={mapState.activeBasemapId}
        onBasemapChange={(nextId) => mapState.setActiveBasemapId(nextId)}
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
    {/snippet}

    {#snippet hudTopStart()}
      <div class="aq-stack aq-gap-2 hud-search-column">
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
          <div class="hud-callout-surface">
            <Callout tone="error">
              <div class="aq-cluster error-callout-row">
                <span>{mapState.errorMessage}</span>
                <Button
                  variant="outlined"
                  size="sm"
                  icon="refresh"
                  disabled={mapState.loading}
                  onClick={reloadLatestMap}
                >
                  再試行
                </Button>
              </div>
            </Callout>
          </div>
        {/if}

        {#if uiState.drawerOpen && uiState.activeTab !== "explore"}
          <div class="hud-drawer-surface">
            <Card
              as="section"
              variant="elevated"
              headingLevel={2}
              title={activeDrawerTitle}
              icon={activeDrawerIcon}
            >
              {#snippet headerActions()}
                <Button
                  icon="close"
                  size="sm"
                  ariaLabel="パネルを閉じる"
                  onClick={() => uiState.closeDrawer()}
                />
              {/snippet}

              <div class="drawer-scroll-body">
                {#if uiState.activeTab === "route"}
                  <div class="aq-stack aq-gap-3">
                    <SegmentedButton
                      value={routeState.travelMode}
                      options={TRAVEL_MODE_ITEMS}
                      ariaLabel="移動手段"
                      size="sm"
                      onChange={handleTravelModeChange}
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
                        onClick={() =>
                          routeState.search(
                            routeState.startId,
                            routeState.goalId,
                          )}
                      >
                        経路を検索
                      </Button>
                      {#if activeRoutePlan}
                        <Button
                          variant="outlined"
                          size="sm"
                          icon="clear"
                          onClick={() => routeState.clear()}
                        >
                          クリア
                        </Button>
                      {/if}
                    </div>

                    {#if activeRoutePlan}
                      <div class="aq-cluster">
                        <Badge
                          value={formatDistanceM(
                            activeRoutePlan.totalDistanceM,
                          )}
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
                        <div
                          class="aq-cluster"
                          role="group"
                          aria-label="背景地図"
                        >
                          {#each mapState.basemaps as entry (entry.id)}
                            <Chip
                              label={entry.label}
                              selected={mapState.activeBasemapId === entry.id}
                              onClick={() =>
                                mapState.setActiveBasemapId(entry.id)}
                            />
                          {/each}
                        </div>
                      </div>
                    {/if}

                    {#if mapState.layers.length > 5}
                      <TextInput
                        type="search"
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
                {:else if uiState.activeTab === "desktop" && IS_TAURI}
                  <DesktopSettingsCard section="all" />
                {/if}
              </div>
            </Card>
          </div>
        {/if}
      </div>
    {/snippet}

    {#snippet hudTopEnd()}
      <div class="aq-stack aq-gap-2 hud-actions-column">
        <div class="hud-toolbar-surface map-actions-toolbar">
          <Toolbar ariaLabel="地図表示操作">
            <Tooltip text="最新の地図に更新（視点を保持）">
              <Button
                variant="tonal"
                size="sm"
                icon="refresh"
                loading={mapState.loading}
                disabled={mapState.loading}
                ariaLabel="最新の地図に更新"
                title=""
                onClick={reloadLatestMap}
              >
                <span class="desktop-action-label">地図更新</span>
              </Button>
            </Tooltip>

            <Tooltip text="全体を表示">
              <Button
                variant="outlined"
                size="sm"
                icon="fit_screen"
                ariaLabel="全体を表示"
                title=""
                onClick={() => mapState.fitAllVisibleLayers()}
              >
                <span class="desktop-action-label">全体表示</span>
              </Button>
            </Tooltip>
          </Toolbar>
        </div>

        {#if activeRoutePlan}
          <div class="route-hud-holder">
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
          </div>
        {/if}
      </div>
    {/snippet}

    {#snippet hudBottomStart()}
      {#if selectedHit}
        <div class="hud-detail-surface">
          <Card
            variant="elevated"
            title={selectedFeatureTitle}
            icon={selectedFeatureSpec.icon}
          >
            {#snippet headerActions()}
              <Button
                icon="close"
                size="sm"
                ariaLabel="詳細を閉じる"
                onClick={() => (searchState.selectedHit = null)}
              />
            {/snippet}

            <div class="aq-stack aq-gap-3 detail-scroll-body">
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
                  onClick={() => {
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
                  onClick={() => {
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
      {:else if mapState.basemaps.length > 1}
        <div class="hud-toolbar-surface basemap-switcher-offset">
          <Toolbar ariaLabel="背景地図切替">
            {#each mapState.basemaps as entry (entry.id)}
              <Button
                variant={entry.id === mapState.activeBasemapId
                  ? "filled"
                  : "text"}
                size="sm"
                pressed={entry.id === mapState.activeBasemapId}
                title={entry.attribution ?? entry.label}
                onClick={() => mapState.setActiveBasemapId(entry.id)}
              >
                {entry.label}
              </Button>
            {/each}
          </Toolbar>
        </div>
      {/if}
    {/snippet}

    {#snippet hudBottomCenter()}
      {#if mapState.loading}
        <div class="status-chip" role="status" aria-live="polite">
          <Progress variant="ring" size="1.1rem" ariaLabel="地図読み込み中" />
          <span>地図を読込中…</span>
        </div>
      {/if}
    {/snippet}

    {#snippet hudBottomEnd()}
      <div class="hud-toolbar-surface">
        <Toolbar ariaLabel="地図向き・現在地操作" orientation="vertical">
          <Button
            variant={mapState.orientationMode === "heading-up"
              ? "filled"
              : "tonal"}
            size="sm"
            icon="explore"
            pressed={mapState.orientationMode === "heading-up"}
            ariaLabel={mapState.orientationMode === "heading-up"
              ? "北向き固定へ切替"
              : "進行方向追従へ切替"}
            title={mapState.orientationMode === "heading-up"
              ? "進行方向上向き"
              : "北上向き"}
            onClick={() =>
              mapState.toggleOrientationMode(routeState.currentPosition)}
          />

          {#if hasCurrentPosition}
            <Button
              variant={mapState.followPosition ? "filled" : "tonal"}
              size="sm"
              icon="my_location"
              pressed={mapState.followPosition}
              ariaLabel="現在地へ戻って追従"
              title="現在地へ追従"
              onClick={recenterOnCurrentPosition}
            />
          {/if}
        </Toolbar>
      </div>
    {/snippet}
  </TectStage>
</div>

<style>
  .basemap-switcher-offset {
    margin-block-end: 1.5rem;
  }

  .detail-scroll-body {
    max-block-size: min(17rem, 36dvh);
    overflow-y: auto;
  }

  .drawer-scroll-body {
    max-block-size: min(26rem, calc(100dvh - 16rem));
    padding-inline-end: 2px;
    overflow-x: hidden;
    overflow-y: auto;
  }

  .error-callout-row {
    justify-content: space-between;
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

  .helper-note {
    margin: 0;
    font-size: 0.78rem;
  }

  .hud-actions-column {
    align-items: flex-end;
  }

  .hud-callout-surface {
    box-shadow: var(--aq-shadow-2);
  }

  .hud-detail-surface {
    inline-size: min(22.5rem, calc(100dvw - 5.5rem));
  }

  .hud-detail-surface :global(.aq-card),
  .hud-drawer-surface :global(.aq-card) {
    background-color: var(--surface-container);
    box-shadow: var(--aq-shadow-2);
  }

  .hud-search-column {
    inline-size: min(23rem, 100%);
    max-inline-size: 100%;
  }

  .hud-toolbar-surface :global(.aq-toolbar) {
    box-shadow: var(--aq-shadow-1);
  }

  .layer-list {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    max-block-size: 15rem;
    overflow-y: auto;
  }

  .layer-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: var(--aq-space-2);
  }

  .map-view-host {
    display: flex;
    flex: 1 1 auto;
    inline-size: 100%;
    min-inline-size: 0;
    block-size: 100%;
    min-block-size: 0;
    overflow: hidden;
  }

  .route-hud-holder {
    inline-size: 100%;
  }

  .section-caption {
    font-size: 0.78rem;
  }

  .status-chip {
    display: inline-flex;
    align-items: center;
    gap: var(--aq-space-2);
    padding: 0.35rem 0.85rem;
    font-size: 0.82rem;
    background-color: var(--surface-container);
    border: 1px solid var(--outline-variant);
    border-radius: var(--aq-radius-full);
    box-shadow: var(--aq-shadow-2);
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
    text-align: start;
    color: var(--on-surface);
    background: transparent;
    border: 0;
    border-block-end: 1px solid var(--outline-variant);
    cursor: pointer;
  }

  @media (hover: hover) {
    .step-btn:hover {
      background-color: var(--aq-hover-overlay);
    }
  }

  .step-btn.is-next {
    color: var(--on-primary-container);
    background-color: var(--primary-container);
  }

  .step-list {
    max-block-size: 12rem;
    margin: 0;
    padding: 0;
    overflow-y: auto;
    list-style: none;
    border: 1px solid var(--outline-variant);
    border-radius: var(--aq-radius-sm);
  }

  @media (max-width: 759.98px) {
    .desktop-action-label {
      display: none;
    }

    .drawer-scroll-body {
      max-block-size: min(21rem, 42dvh);
    }

    .hud-actions-column {
      align-items: stretch;
      inline-size: 100%;
    }

    .hud-detail-surface {
      inline-size: calc(100dvw - 5rem);
    }

    .hud-search-column {
      inline-size: 100%;
    }

    .hud-toolbar-surface :global(.aq-toolbar .aq-btn) {
      inline-size: var(--aq-control-min-h-sm);
      padding-inline: 0;
    }

    .hud-toolbar-surface :global(.aq-toolbar .aq-btn-label) {
      display: none;
    }

    .map-actions-toolbar {
      align-self: flex-end;
    }

    .map-view-host :global(.aq-stage-hud) {
      grid-template-rows: auto auto minmax(0, 1fr) auto;
      grid-template-columns: minmax(0, 1fr) auto;
      gap: var(--aq-space-2);
      padding: var(--aq-space-2);
    }

    .map-view-host :global(.aq-hud-slot.is-top-start) {
      grid-row: 1;
      grid-column: 1 / -1;
      justify-self: stretch;
    }

    .map-view-host :global(.aq-hud-slot.is-top-end) {
      grid-row: 2;
      grid-column: 1 / -1;
      align-self: start;
      justify-self: stretch;
    }

    .map-view-host :global(.aq-hud-slot.is-bottom-start) {
      grid-row: 4;
      grid-column: 1;
    }

    .map-view-host :global(.aq-hud-slot.is-bottom-center) {
      grid-row: 4;
      grid-column: 1 / -1;
    }

    .map-view-host :global(.aq-hud-slot.is-bottom-end) {
      grid-row: 4;
      grid-column: 2;
    }

    .route-hud-holder {
      order: -1;
    }
  }
</style>
