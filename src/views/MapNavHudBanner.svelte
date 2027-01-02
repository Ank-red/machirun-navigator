<!-- 経路案内実行中に地図上段へ表示するコンパクトなターンバイターン HUD バナー -->
<script lang="ts">
  import type {
    MapOrientationMode,
    RouteGuidanceManeuver,
    RoutePlan,
    RouteProgress,
    TravelMode,
  } from "@ankred/toolkit-machirun";
  import {
    estimateRemainingDurationSec,
    formatDistanceM,
    formatDurationSec,
  } from "@ankred/toolkit-machirun/routing";
  import { Badge, Button, Card, Icon } from "aquarim/svelte";
  import { TRAVEL_MODE_SPECS } from "../core/routingAdapter.ts";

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

  let {
    routePlan,
    progress = null,
    travelMode = "driving",
    orientationMode = "north-up",
    rerouteNotice = "",
    onToggleOrientation,
    onStopRoute,
  }: {
    routePlan: RoutePlan;
    progress?: RouteProgress | null;
    travelMode?: TravelMode;
    orientationMode?: MapOrientationMode;
    rerouteNotice?: string;
    onToggleOrientation?: () => void;
    onStopRoute?: () => void;
  } = $props();

  const nextStep = $derived(
    routePlan.steps[progress?.nextStepIndex ?? 0] ?? routePlan.steps[0] ?? null,
  );
  const modeSpec = $derived(
    TRAVEL_MODE_SPECS[routePlan.travelMode ?? travelMode],
  );
  const remainingDistanceText = $derived(
    formatDistanceM(
      progress ? progress.remainingDistanceM : routePlan.totalDistanceM,
    ),
  );
  const remainingDurationText = $derived(
    formatDurationSec(estimateRemainingDurationSec(routePlan, progress)),
  );

  function resolveNextStepDistanceText(
    currentProgress: RouteProgress | null,
    step: RoutePlan["steps"][number] | null,
  ): string {
    if (currentProgress) {
      return formatDistanceM(currentProgress.distanceToNextStepM);
    }
    if (step) {
      return formatDistanceM(step.distanceM);
    }
    return "--";
  }

  function resolveManeuverIcon(
    currentProgress: RouteProgress | null,
    step: RoutePlan["steps"][number] | null,
  ): string {
    if (currentProgress?.isArrived) return "flag";
    if (step) return MANEUVER_ICONS[step.maneuver];
    return "navigation";
  }

  const nextStepDistanceText = $derived(
    resolveNextStepDistanceText(progress, nextStep),
  );
  const headlineText = $derived(
    progress?.isArrived
      ? "目的地に到着しました"
      : (nextStep?.instruction ?? "経路に沿って進行"),
  );
  const maneuverIcon = $derived(resolveManeuverIcon(progress, nextStep));
</script>

<div class="nav-hud-wrap" role="status" aria-live="polite">
  <Card variant="elevated">
    <div class="nav-hud-inner">
      <div class="hud-main">
        <div
          class={progress?.isOffRoute
            ? "hud-icon-box is-offroute"
            : "hud-icon-box"}
        >
          <Icon
            name={progress?.isOffRoute ? "alt_route" : maneuverIcon}
            size="1.25rem"
          />
        </div>

        <div class="hud-text">
          <div class="hud-instruction">{headlineText}</div>
          <div class="aq-cluster aq-gap-1 hud-meta">
            {#if !progress?.isArrived}
              <span class="hud-distance mono"
                >次まで {nextStepDistanceText}</span
              >
            {/if}
            <span class="mono">残り {remainingDistanceText}</span>
            <span class="mono">{remainingDurationText}</span>
            <Badge value={modeSpec.label} tone="secondary" />
          </div>
          {#if rerouteNotice}
            <div class="notice-primary">{rerouteNotice}</div>
          {:else if progress?.isOffRoute}
            <div class="notice-error mono">
              ルート逸脱 ({formatDistanceM(progress.deviationM)})
            </div>
          {/if}
        </div>
      </div>

      <div class="aq-cluster aq-gap-1 hud-actions">
        <Button
          variant={orientationMode === "heading-up" ? "filled" : "outlined"}
          size="sm"
          icon={orientationMode === "heading-up" ? "navigation" : "explore"}
          pressed={orientationMode === "heading-up"}
          ariaLabel={orientationMode === "heading-up"
            ? "北を上にする"
            : "進行方向を上にする"}
          title={orientationMode === "heading-up"
            ? "進行方向が上（クリックで北が上）"
            : "北が上（クリックで進行方向が上）"}
          onClick={() => onToggleOrientation?.()}
        />
        <Button
          variant="tonal"
          tone="error"
          size="sm"
          icon="close"
          ariaLabel="案内を終了"
          onClick={() => onStopRoute?.()}
        >
          <span class="stop-label">終了</span>
        </Button>
      </div>
    </div>
  </Card>
</div>

<style>
  .hud-actions {
    flex-shrink: 0;
    flex-wrap: nowrap;
  }

  .hud-distance {
    font-weight: 600;
  }

  .hud-icon-box {
    display: inline-flex;
    flex-shrink: 0;
    justify-content: center;
    align-items: center;
    inline-size: 2.35rem;
    block-size: 2.35rem;
    color: var(--on-primary);
    background-color: var(--primary);
    border-radius: var(--aq-radius-md);
  }

  .hud-icon-box.is-offroute {
    color: var(--on-error-container);
    background-color: var(--error-container);
  }

  .hud-instruction {
    display: -webkit-box;
    overflow: hidden;
    font-size: 0.92rem;
    font-weight: 700;
    line-height: 1.3;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow-wrap: anywhere;
    -webkit-box-orient: vertical;
  }

  .hud-main {
    display: flex;
    flex: 1 1 auto;
    align-items: center;
    gap: var(--aq-space-2);
    min-inline-size: 0;
  }

  .hud-meta {
    font-size: 0.76rem;
  }

  .hud-text {
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
    min-inline-size: 0;
  }

  .nav-hud-inner {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: var(--aq-space-3);
  }

  .nav-hud-wrap {
    max-inline-size: min(34rem, 100%);
  }

  .nav-hud-wrap :global(.aq-card) {
    padding: var(--aq-space-3);
    background-color: var(--surface-container);
    box-shadow: var(--aq-shadow-2);
  }

  .notice-error {
    font-size: 0.76rem;
    color: var(--error);
  }

  .notice-primary {
    font-size: 0.76rem;
    color: var(--primary);
  }

  @media (max-width: 759.98px) {
    .stop-label {
      display: none;
    }
  }
</style>
