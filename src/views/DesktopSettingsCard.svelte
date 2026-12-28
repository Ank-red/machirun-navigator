<!-- Tauri デスクトップ専用：VRChat 現在地連携・SteamVR オーバーレイ・匿名移動ログ送信カード -->
<script lang="ts">
  import { onMount } from "svelte";
  import { resolveOscRelayRoleDisplay } from "../core/oscBridge.ts";
  import { IS_TAURI } from "../core/platform.ts";
  import {
    resolveHeadLockedPlacementOptionId,
    VR_HEAD_LOCKED_PLACEMENT_OPTIONS,
    VR_MOUNT_PRESET_OPTIONS,
  } from "../core/vrOverlay.ts";
  import {
    desktopState,
    flushTelemetryNow,
    handleStartOsc,
    handleStopOsc,
    persistOscConnectionFields,
    setOscBindMode,
    setTelemetryOptIn,
  } from "../states/desktopState.svelte.ts";
  import {
    refreshVrOverlayPreview,
    selectVrOverlayHeadLockedPreset,
    selectVrOverlayMountPreset,
    selectVrOverlayPlacement,
    setVrPreviewVisible,
    switchVrPeerApp,
    toggleVrOverlayRunning,
    vrOverlayState,
  } from "../states/vrOverlayState.svelte.ts";

  const {
    section = "all",
    headingLevel,
  }: {
    /** 表示セクション（既定 `"all"`、`SettingsDialog` では個別カテゴリ指定） */
    section?: "all" | "vr" | "osc-telemetry";
    /** カード見出しレベル（省略時は `section === "all"` で `3`、設定ダイアログ内は `4`） */
    headingLevel?: 3 | 4;
  } = $props();

  const uid = $props.id();
  const headingTag = $derived(
    `h${headingLevel ?? (section === "all" ? 3 : 4)}` as "h3" | "h4",
  );
  const showOscTelemetry = $derived(
    section === "all" || section === "osc-telemetry",
  );
  const showVr = $derived(section === "all" || section === "vr");

  const oscRoleDisplay = $derived(
    resolveOscRelayRoleDisplay(desktopState.oscRelayRole),
  );

  const vrStatusLabel = $derived.by(() => {
    if (!vrOverlayState.status.running) return "停止中";
    if (!vrOverlayState.status.steamvrConnected) return "SteamVR 待機中";
    return vrOverlayState.status.visible ? "VR 表示中" : "待機中";
  });

  const activeHeadLockedPresetId = $derived(
    resolveHeadLockedPlacementOptionId(vrOverlayState.config.headLocked),
  );

  onMount(() => {
    if (!IS_TAURI || !showVr) return undefined;
    setVrPreviewVisible(true);
    return () => {
      setVrPreviewVisible(false);
    };
  });
</script>

{#if IS_TAURI}
  {#if showOscTelemetry}
    <article class="border no-elevate desktop-card">
      <div class="vr-header">
        <svelte:element this={headingTag} class="no-margin card-heading">
          <i>sensors</i>
          <span>VRChat 現在地連携</span>
        </svelte:element>
        <span
          class={["chip tiny no-margin", oscRoleDisplay.chipClass]}
          title={oscRoleDisplay.description}
        >
          {oscRoleDisplay.label}
        </span>
      </div>
      <p class="small-text muted no-margin">
        VRChat のカメラ位置を受信し、地図上に現在地マーカーを表示します。
      </p>

      <div class="row wrap">
        {#if desktopState.oscListening}
          <button
            type="button"
            class="error small responsive"
            onclick={() => void handleStopOsc()}
          >
            <i>stop_circle</i>
            <span>VRChat 現在地連携を停止</span>
          </button>
        {:else}
          <button
            type="button"
            class="primary small responsive"
            onclick={() => void handleStartOsc()}
          >
            <i>play_arrow</i>
            <span>VRChat 現在地連携を開始</span>
          </button>
        {/if}
      </div>

      <div class="small-text">
        状態: {desktopState.oscListening
          ? `接続待機・受信中（${oscRoleDisplay.label}${desktopState.oscBoundPort ? ` / UDP ${desktopState.oscBoundPort}` : ""}）`
          : desktopState.oscRelayRole === "conflict"
            ? "ポート競合により停止中"
            : "停止中"}
      </div>

      {#if desktopState.latestPosition}
        <div class="surface-container-low padding round small-text mono">
          <div>
            X: {desktopState.latestPosition.x.toFixed(1)} / Y: {desktopState.latestPosition.y.toFixed(
              1,
            )} / Z: {desktopState.latestPosition.z.toFixed(1)}
          </div>
          {#if desktopState.latestPosition.headingCalibrated}
            <div class="primary-text">
              方位補正済み（オフセット: {Math.round(
                desktopState.latestPosition.headingOffsetDeg ?? 0,
              )}°）
            </div>
          {/if}
        </div>
      {/if}

      {#if desktopState.oscError}
        <p class="small-text error-text no-margin">{desktopState.oscError}</p>
      {/if}

      <details class="port-details">
        <summary class="small-text muted">
          接続方式・ポート詳細設定（通常は変更不要）
        </summary>
        <div class="osc-mode-section">
          <div
            class="placement-row"
            role="group"
            aria-label="OSC ポート割当方式"
          >
            <button
              type="button"
              class={[
                "small max",
                desktopState.oscMode === "auto" ? "primary" : "border",
              ]}
              aria-pressed={desktopState.oscMode === "auto"}
              disabled={desktopState.oscListening}
              onclick={() => setOscBindMode("auto")}
            >
              <span>自動（空きポート）</span>
            </button>
            <button
              type="button"
              class={[
                "small max",
                desktopState.oscMode === "manual" ? "primary" : "border",
              ]}
              aria-pressed={desktopState.oscMode === "manual"}
              disabled={desktopState.oscListening}
              onclick={() => setOscBindMode("manual")}
            >
              <span>固定ポート共有</span>
            </button>
          </div>
          <p class="small-text muted no-margin">
            {desktopState.oscMode === "auto"
              ? "OSCQuery で空きポートを自動割当し、9001 番ポートの競合を回避します。"
              : "指定した固定ポートで待ち受け、対応アプリ間で座標を共有中継します。"}
          </p>
        </div>
        <div class="osc-grid">
          <div class="field label border small">
            <input
              id={`${uid}-osc-host`}
              name="oscHost"
              type="text"
              aria-label="OSC 受信ホスト"
              bind:value={desktopState.oscHost}
              onchange={() => persistOscConnectionFields()}
              disabled={desktopState.oscListening}
            />
            <label for={`${uid}-osc-host`}>ホスト</label>
          </div>
          <div class="field label border small">
            <input
              id={`${uid}-osc-port`}
              name="oscPort"
              type="number"
              min="1"
              max="65535"
              class="mono"
              aria-label="OSC 受信ポート"
              bind:value={desktopState.oscPort}
              onchange={() => persistOscConnectionFields()}
              disabled={desktopState.oscListening}
            />
            <label for={`${uid}-osc-port`}>
              {desktopState.oscMode === "auto"
                ? "フォールバックポート"
                : "受信ポート"}
            </label>
          </div>
        </div>
      </details>
    </article>

    <article class="border no-elevate desktop-card">
      <svelte:element this={headingTag} class="no-margin card-heading">
        <i>shield</i>
        <span>匿名移動ログの送信協力</span>
      </svelte:element>

      <label class="switch telemetry-switch">
        <input
          id={`${uid}-telemetry-opt-in`}
          name="telemetryOptIn"
          type="checkbox"
          aria-label="匿名移動ログの送信に協力する"
          checked={desktopState.telemetryOptedIn}
          onchange={(ev) => setTelemetryOptIn(ev.currentTarget.checked)}
        />
        <span
          >匿名移動ログの送信に協力する（道路網の自動構築に活用されます）</span
        >
      </label>

      <div class="row wrap middle-align">
        <span class="small-text max">
          送信待ち: <span class="mono"
            >{desktopState.telemetryBufferedCount}</span
          > 件
        </span>
        <button
          type="button"
          class="small border"
          disabled={!desktopState.telemetryOptedIn ||
            desktopState.telemetryBusy ||
            desktopState.telemetryBufferedCount === 0}
          onclick={() => void flushTelemetryNow()}
        >
          <i>send</i>
          <span>{desktopState.telemetryBusy ? "送信中…" : "今すぐ送信"}</span>
        </button>
      </div>

      {#if desktopState.telemetryOptedIn && desktopState.telemetryOwnerRole === "standby"}
        <p class="small-text muted no-margin">
          現在 {desktopState.telemetryOwnerName ?? "他の対応アプリ"} が代表して送信を担当しているため、このアプリからの重複送信は自動待機中です。
        </p>
      {/if}
      {#if desktopState.telemetryNotice}
        <p class="small-text primary-text no-margin">
          {desktopState.telemetryNotice}
        </p>
      {/if}
      {#if desktopState.telemetryError}
        <p class="small-text error-text no-margin">
          {desktopState.telemetryError}
        </p>
      {/if}
    </article>
  {/if}

  {#if showVr}
    <article class="border no-elevate desktop-card">
      <div class="vr-header">
        <svelte:element this={headingTag} class="no-margin card-heading">
          <i>vrpano</i>
          <span>SteamVR オーバーレイ</span>
        </svelte:element>
        <span
          class={[
            "chip tiny no-margin",
            vrOverlayState.status.running &&
            vrOverlayState.status.steamvrConnected
              ? "primary"
              : vrOverlayState.status.running
                ? "secondary"
                : "border",
          ]}
        >
          {vrStatusLabel}
        </span>
      </div>

      <p class="small-text muted no-margin">
        SteamVR 起動時のみ自動で接続し、周辺の道路地図と次の案内を VR
        空間に表示します（強制起動は行いません）。
      </p>

      <div class="row wrap">
        <button
          type="button"
          class={[
            "small responsive",
            vrOverlayState.status.running ? "error" : "primary",
          ]}
          disabled={vrOverlayState.isBusy}
          onclick={() => void toggleVrOverlayRunning()}
        >
          <i>{vrOverlayState.status.running ? "stop_circle" : "play_arrow"}</i>
          <span>
            {vrOverlayState.status.running
              ? "VR オーバーレイを停止"
              : "VR オーバーレイを開始"}
          </span>
        </button>
      </div>

      <div class="placement-row" role="group" aria-label="VR パネル配置">
        <button
          type="button"
          class={[
            "small max",
            vrOverlayState.config.placement === "wrist" ? "primary" : "border",
          ]}
          aria-pressed={vrOverlayState.config.placement === "wrist"}
          disabled={vrOverlayState.isBusy}
          onclick={() => void selectVrOverlayPlacement("wrist")}
        >
          <i>watch</i>
          <span>左手首</span>
        </button>
        <button
          type="button"
          class={[
            "small max",
            vrOverlayState.config.placement === "headLocked"
              ? "primary"
              : "border",
          ]}
          aria-pressed={vrOverlayState.config.placement === "headLocked"}
          disabled={vrOverlayState.isBusy}
          onclick={() => void selectVrOverlayPlacement("headLocked")}
        >
          <i>center_focus_strong</i>
          <span>視界固定</span>
        </button>
      </div>

      {#if vrOverlayState.config.placement === "wrist"}
        <div class="sub-placement-section">
          <div class="small-text muted">手装着の位置</div>
          <div class="mount-grid" role="group" aria-label="手装着の位置">
            {#each VR_MOUNT_PRESET_OPTIONS as option (option.value)}
              <button
                type="button"
                class={[
                  "small",
                  vrOverlayState.config.mountPreset === option.value
                    ? "primary"
                    : "border",
                ]}
                aria-pressed={vrOverlayState.config.mountPreset ===
                  option.value}
                disabled={vrOverlayState.isBusy}
                onclick={() => void selectVrOverlayMountPreset(option.value)}
              >
                <span>{option.label}</span>
              </button>
            {/each}
          </div>
        </div>
      {:else}
        <div class="sub-placement-section">
          <div class="small-text muted">視界固定時の配置</div>
          <div
            class="hud-preset-list"
            role="group"
            aria-label="視界固定時の配置"
          >
            {#each VR_HEAD_LOCKED_PLACEMENT_OPTIONS as option (option.id)}
              <button
                type="button"
                class={[
                  "small responsive",
                  activeHeadLockedPresetId === option.id ? "primary" : "border",
                ]}
                aria-pressed={activeHeadLockedPresetId === option.id}
                disabled={vrOverlayState.isBusy}
                onclick={() => void selectVrOverlayHeadLockedPreset(option.id)}
              >
                <span>{option.label}</span>
              </button>
            {/each}
          </div>
        </div>
      {/if}

      {#if vrOverlayState.previewDataUrl}
        <div class="vr-preview fill round">
          <img
            src={vrOverlayState.previewDataUrl}
            alt="VR オーバーレイの表示プレビュー"
            class="vr-preview-img"
          />
        </div>
      {/if}

      <div class="row wrap middle-align">
        <span class="small-text muted max">
          {vrOverlayState.status.backendName}
        </span>
        <button
          type="button"
          class="small border"
          disabled={vrOverlayState.isRenderingPreview}
          onclick={() => void refreshVrOverlayPreview({ force: true })}
        >
          <i>refresh</i>
          <span>プレビュー更新</span>
        </button>
      </div>

      {#if vrOverlayState.status.peers.length >= 2}
        <div class="peer-row">
          <span class="small-text muted">共存アプリ:</span>
          {#each vrOverlayState.status.peers as peer (peer.appId)}
            <button
              type="button"
              class={[
                "chip tiny no-margin",
                vrOverlayState.status.activePeerId === peer.appId
                  ? "primary"
                  : "border",
              ]}
              onclick={() => void switchVrPeerApp(peer.appId)}
            >
              {peer.shortLabel}
            </button>
          {/each}
        </div>
      {/if}

      {#if vrOverlayState.errorMessage}
        <p class="small-text error-text no-margin">
          {vrOverlayState.errorMessage}
        </p>
      {:else if vrOverlayState.status.lastError}
        <p class="small-text muted no-margin">
          {vrOverlayState.status.lastError}
        </p>
      {/if}
    </article>
  {/if}
{/if}

<style>
  .desktop-card {
    display: flex;
    flex-direction: column;
    gap: 0.55rem;
    margin: 0;
    padding: 0.85rem;
  }

  .card-heading {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    font-size: 0.96rem;
    font-weight: 600;
    line-height: 1.35;
  }

  .vr-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.4rem;
    flex-wrap: wrap;
  }

  .placement-row {
    display: flex;
    gap: 0.4rem;
  }

  .placement-row button {
    margin: 0;
  }

  .sub-placement-section {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }

  .mount-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.35rem;
  }

  .hud-preset-list {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }

  .mount-grid button,
  .hud-preset-list button {
    margin: 0;
  }

  .mount-grid button {
    padding-inline: 0.4rem;
    min-inline-size: 0;
    font-size: 0.78rem;
  }

  .hud-preset-list button {
    block-size: auto;
    min-block-size: 2.25rem;
    padding-block: 0.35rem;
    white-space: normal;
    line-height: 1.25;
    text-align: start;
  }

  .vr-preview {
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0.35rem;
    max-block-size: 13rem;
    overflow: hidden;
  }

  .vr-preview-img {
    max-inline-size: 100%;
    max-block-size: 12rem;
    object-fit: contain;
  }

  .peer-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem;
  }

  .port-details {
    border-top: 1px solid var(--outline-variant);
    padding-top: 0.45rem;
  }

  .port-details summary {
    cursor: pointer;
    margin-bottom: 0.45rem;
  }

  .osc-mode-section {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    margin-bottom: 0.55rem;
  }

  .osc-grid {
    display: grid;
    grid-template-columns: minmax(0, 1.2fr) minmax(0, 1.1fr);
    gap: 0.45rem;
  }

  @media (max-width: 420px) {
    .osc-grid {
      grid-template-columns: minmax(0, 1fr);
    }
  }

  .telemetry-switch {
    align-items: flex-start;
    gap: 0.65rem;
  }

  .muted {
    opacity: 0.78;
  }
</style>
