<!-- Tauri デスクトップ専用：VRChat 現在地連携・匿名移動ログ送信カード -->
<script lang="ts">
  import {
    desktopState,
    flushTelemetryNow,
    handleStartOsc,
    handleStopOsc,
    setTelemetryOptIn,
  } from "../states/desktopState.svelte.ts";

  const uid = $props.id();
</script>

<article class="border no-elevate desktop-card">
  <h6 class="small no-margin card-heading">
    <i>sensors</i>
    <span>VRChat 現在地連携</span>
  </h6>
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
    状態: {desktopState.oscListening ? "接続待機・受信中" : "停止中"}
  </div>

  {#if desktopState.latestPosition}
    <div class="surface-container-low padding round small-text mono-text">
      X: {desktopState.latestPosition.x.toFixed(1)} / Y: {desktopState.latestPosition.y.toFixed(
        1,
      )} / Z: {desktopState.latestPosition.z.toFixed(1)}
    </div>
  {/if}

  {#if desktopState.oscError}
    <p class="small-text error-text no-margin">{desktopState.oscError}</p>
  {/if}

  <details class="port-details">
    <summary class="small-text muted"
      >接続ポート詳細設定（通常は変更不要）</summary
    >
    <div class="osc-grid">
      <div class="field label border small">
        <input
          id={`${uid}-osc-host`}
          type="text"
          bind:value={desktopState.oscHost}
          disabled={desktopState.oscListening}
        />
        <label for={`${uid}-osc-host`}>ホスト</label>
      </div>
      <div class="field label border small">
        <input
          id={`${uid}-osc-port`}
          type="number"
          min="1"
          max="65535"
          bind:value={desktopState.oscPort}
          disabled={desktopState.oscListening}
        />
        <label for={`${uid}-osc-port`}>受信ポート</label>
      </div>
    </div>
  </details>
</article>

<article class="border no-elevate desktop-card">
  <h6 class="small no-margin card-heading">
    <i>shield</i>
    <span>匿名移動ログの送信協力</span>
  </h6>

  <label class="switch telemetry-switch">
    <input
      type="checkbox"
      checked={desktopState.telemetryOptedIn}
      onchange={(ev) => setTelemetryOptIn(ev.currentTarget.checked)}
    />
    <span>匿名移動ログの送信に協力する（道路網の自動構築に活用されます）</span>
  </label>

  <div class="row wrap middle-align">
    <span class="small-text max">
      送信待ち: {desktopState.telemetryBufferedCount} 件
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
  }

  .port-details {
    border-top: 1px solid var(--outline-variant);
    padding-top: 0.45rem;
  }

  .port-details summary {
    cursor: pointer;
    margin-bottom: 0.45rem;
  }

  .osc-grid {
    display: grid;
    grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr);
    gap: 0.45rem;
  }

  .telemetry-switch {
    align-items: flex-start;
    gap: 0.65rem;
  }

  .muted {
    opacity: 0.78;
  }

  .mono-text {
    font-family: var(--font-mono);
  }
</style>
