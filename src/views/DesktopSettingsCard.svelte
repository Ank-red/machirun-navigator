<!-- Tauri デスクトップ専用：ループバック限定 OSC 受信・オプトイン E2EE 移動ログ収集カード -->
<script lang="ts">
  import {
    desktopState,
    flushTelemetryEnvelope,
    handleStartOsc,
    handleStopOsc,
    setTelemetryOptIn,
  } from "../states/desktopState.svelte.ts";

  const uid = $props.id();
</script>

<article class="border no-elevate desktop-card">
  <h6 class="small no-margin">
    <i>sensors</i>
    <span>OSC 位置受信（ループバック限定）</span>
  </h6>
  <p class="small-text muted no-margin">
    VRChat の <code>/usercamera/Pose</code> をローカル宛先（<code
      >127.0.0.1</code
    >
    / <code>::1</code>）のみで受信し、地図上の現在地マーカーへ反映します。
  </p>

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

  <div class="row wrap">
    {#if desktopState.oscListening}
      <button
        type="button"
        class="error small"
        onclick={() => void handleStopOsc()}
      >
        <i>stop_circle</i>
        <span>受信を停止</span>
      </button>
    {:else}
      <button
        type="button"
        class="primary small"
        onclick={() => void handleStartOsc()}
      >
        <i>play_arrow</i>
        <span>受信を開始</span>
      </button>
    {/if}
    <span class="small-text">
      {desktopState.oscListening ? "待機・受信中" : "停止中"}
    </span>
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
</article>

<article class="border no-elevate desktop-card">
  <h6 class="small no-margin">
    <i>shield</i>
    <span>移動ログ収集（任意・E2EE 暗号化）</span>
  </h6>
  <p class="small-text muted no-margin">
    既定はオフです。同意した場合のみ匿名化された移動座標をメモリ内へ一時記録し、公開鍵で暗号化した封筒ファイル保存または指定
    HTTPS 宛先へ送信できます。
  </p>

  <label class="switch">
    <input
      type="checkbox"
      checked={desktopState.telemetryOptedIn}
      onchange={(ev) => setTelemetryOptIn(ev.currentTarget.checked)}
    />
    <span>移動ログ収集に同意して記録する</span>
  </label>

  <div class="small-text">
    未送信バッファ: {desktopState.telemetryBufferedCount} 件
  </div>

  <div class="field textarea label border small">
    <textarea
      id={`${uid}-pubkey`}
      rows="3"
      bind:value={desktopState.telemetryPublicKeyInput}
      placeholder={'{"keyId":"...","publicKeyBase64Url":"..."}'}></textarea>
    <label for={`${uid}-pubkey`}>受信側公開鍵 JSON</label>
  </div>

  <div class="field label border small">
    <input
      id={`${uid}-dropbox`}
      type="url"
      bind:value={desktopState.telemetryDropboxUrl}
      placeholder="https://example.org/ingest"
    />
    <label for={`${uid}-dropbox`}>HTTPS Drop Box 送信先 URL（任意）</label>
  </div>

  <div class="row wrap">
    <button
      type="button"
      class="small border"
      disabled={!desktopState.telemetryOptedIn || desktopState.telemetryBusy}
      onclick={() => void flushTelemetryEnvelope("file")}
    >
      <i>save</i>
      <span>暗号化封筒を保存</span>
    </button>
    <button
      type="button"
      class="small primary"
      disabled={!desktopState.telemetryOptedIn || desktopState.telemetryBusy}
      onclick={() => void flushTelemetryEnvelope("dropbox")}
    >
      <i>send</i>
      <span>HTTPS で送信</span>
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

  .osc-grid {
    display: grid;
    grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr);
    gap: 0.45rem;
  }

  .muted {
    opacity: 0.78;
  }

  .mono-text {
    font-family: var(--font-mono);
  }
</style>
