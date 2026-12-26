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

<div
  class="nav-hud surface-container-high elevate"
  role="status"
  aria-live="polite"
>
  <div class="hud-main">
    <div
      class={[
        "hud-icon-box",
        progress?.isOffRoute ? "error-container" : "primary",
      ]}
    >
      <i>{progress?.isOffRoute ? "alt_route" : maneuverIcon}</i>
    </div>

    <div class="hud-text">
      <div class="hud-instruction">{headlineText}</div>
      <div class="hud-meta">
        {#if !progress?.isArrived}
          <span class="hud-distance mono">次まで {nextStepDistanceText}</span>
        {/if}
        <span class="mono">残り {remainingDistanceText}</span>
        <span class="mono">{remainingDurationText}</span>
        <span class="chip tiny border no-margin hud-mode-chip">
          <i>{modeSpec.icon}</i>
          <span>{modeSpec.label}</span>
        </span>
      </div>
      {#if rerouteNotice}
        <div class="small-text primary-text">{rerouteNotice}</div>
      {:else if progress?.isOffRoute}
        <div class="small-text error-text mono">
          ルート逸脱 ({formatDistanceM(progress.deviationM)})
        </div>
      {/if}
    </div>
  </div>

  <div class="hud-actions">
    <button
      type="button"
      class={[
        "circle small",
        orientationMode === "heading-up" ? "primary active" : "border",
      ]}
      aria-pressed={orientationMode === "heading-up"}
      aria-label={orientationMode === "heading-up"
        ? "北を上にする"
        : "進行方向を上にする"}
      title={orientationMode === "heading-up"
        ? "進行方向が上（クリックで北が上）"
        : "北が上（クリックで進行方向が上）"}
      onclick={() => onToggleOrientation?.()}
    >
      <i>{orientationMode === "heading-up" ? "navigation" : "explore"}</i>
    </button>
    <button
      type="button"
      class="small error-container"
      aria-label="案内を終了"
      onclick={() => onStopRoute?.()}
    >
      <i>close</i>
      <span class="m l">終了</span>
    </button>
  </div>
</div>

<style>
  .nav-hud {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.6rem;
    padding: 0.55rem 0.7rem;
    border-radius: 0.85rem;
    border: 1px solid var(--outline-variant);
    max-inline-size: min(560px, 100%);
    pointer-events: auto;
  }

  .hud-main {
    display: flex;
    align-items: center;
    gap: 0.55rem;
    min-inline-size: 0;
    flex: 1;
  }

  .hud-icon-box {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    inline-size: 2.35rem;
    block-size: 2.35rem;
    border-radius: 0.65rem;
    flex-shrink: 0;
  }

  .hud-text {
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
    min-inline-size: 0;
  }

  .hud-instruction {
    font-size: 0.92rem;
    font-weight: 700;
    line-height: 1.25;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
    overflow-wrap: anywhere;
  }

  .hud-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.45rem;
    font-size: 0.76rem;
    opacity: 0.9;
  }

  .hud-distance {
    font-weight: 600;
  }

  .hud-mode-chip {
    padding-inline: 0.45rem;
    block-size: 1.35rem;
    font-size: 0.7rem;
  }

  .hud-actions {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    flex-shrink: 0;
  }

  .hud-actions button {
    margin: 0;
  }
</style>
