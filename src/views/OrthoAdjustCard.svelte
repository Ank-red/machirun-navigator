<!-- オルソ画像背景のローカル読込・不透明度・bounds / worldBounds 相互調整カード -->
<script lang="ts">
  import {
    getCurrentOrthoWorldBounds,
    navState,
    setLocalOverlayImageFile,
    updateBackgroundOpacity,
    updateOrthoGeoBounds,
    updateOrthoWorldBounds,
  } from "../states/navigatorState.svelte.ts";

  const uid = $props.id();

  let minX = $state("0");
  let maxX = $state("100");
  let minZ = $state("0");
  let maxZ = $state("100");

  let minLon = $state("135.97");
  let maxLon = $state("136.01");
  let minLat = $state("35.99");
  let maxLat = $state("36.01");

  const currentOpacity = $derived(
    navState.background.kind === "image" || navState.background.kind === "xyz"
      ? (navState.background.opacity ?? 0.75)
      : 0.75,
  );

  $effect(() => {
    const wb = getCurrentOrthoWorldBounds();
    minX = wb.minX.toFixed(1);
    maxX = wb.maxX.toFixed(1);
    minZ = wb.minZ.toFixed(1);
    maxZ = wb.maxZ.toFixed(1);
    const gb =
      navState.background.kind === "image"
        ? navState.background.bounds
        : navState.orthoBaseGeoBounds;
    minLon = gb.minLon.toFixed(6);
    maxLon = gb.maxLon.toFixed(6);
    minLat = gb.minLat.toFixed(6);
    maxLat = gb.maxLat.toFixed(6);
  });

  function handleOverlayImageUpload(ev: Event): void {
    const input = ev.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    setLocalOverlayImageFile(file);
    input.value = "";
  }

  function applyWorldBounds(): void {
    const parsed = {
      minX: Number(minX),
      maxX: Number(maxX),
      minZ: Number(minZ),
      maxZ: Number(maxZ),
    };
    if (
      !Number.isFinite(parsed.minX) ||
      !Number.isFinite(parsed.maxX) ||
      !Number.isFinite(parsed.minZ) ||
      !Number.isFinite(parsed.maxZ) ||
      parsed.minX >= parsed.maxX ||
      parsed.minZ >= parsed.maxZ
    ) {
      return;
    }
    updateOrthoWorldBounds(parsed);
  }

  function applyGeoBounds(): void {
    const parsed = {
      minLon: Number(minLon),
      maxLon: Number(maxLon),
      minLat: Number(minLat),
      maxLat: Number(maxLat),
    };
    if (
      !Number.isFinite(parsed.minLon) ||
      !Number.isFinite(parsed.maxLon) ||
      !Number.isFinite(parsed.minLat) ||
      !Number.isFinite(parsed.maxLat) ||
      parsed.minLon >= parsed.maxLon ||
      parsed.minLat >= parsed.maxLat
    ) {
      return;
    }
    updateOrthoGeoBounds(parsed);
  }
</script>

<article class="border no-elevate ortho-card">
  <div class="row middle-align">
    <h6 class="small max no-margin">オルソ画像・位置調整</h6>
    <label class="button small border">
      <i>image</i>
      <span>画像選択</span>
      <input
        type="file"
        accept="image/png,image/webp,image/avif,image/jpeg"
        hidden
        onchange={handleOverlayImageUpload}
      />
    </label>
  </div>

  {#if navState.background.kind !== "none"}
    <div class="field middle-align no-margin">
      <span class="small-text"
        >不透明度 ({Math.round(currentOpacity * 100)}%)</span
      >
      <label class="slider tiny max">
        <input
          type="range"
          min="0"
          max="1"
          step="0.05"
          value={currentOpacity}
          oninput={(ev) =>
            updateBackgroundOpacity(Number(ev.currentTarget.value))}
        />
        <span></span>
      </label>
    </div>
  {/if}

  {#if navState.background.kind === "image"}
    <div class="small-text bold">ワールド座標境界 (worldBounds, m)</div>
    <div class="bounds-grid">
      <div class="field label border small">
        <input id={`${uid}-minx`} type="number" step="any" bind:value={minX} />
        <label for={`${uid}-minx`}>minX</label>
      </div>
      <div class="field label border small">
        <input id={`${uid}-maxx`} type="number" step="any" bind:value={maxX} />
        <label for={`${uid}-maxx`}>maxX</label>
      </div>
      <div class="field label border small">
        <input id={`${uid}-minz`} type="number" step="any" bind:value={minZ} />
        <label for={`${uid}-minz`}>minZ</label>
      </div>
      <div class="field label border small">
        <input id={`${uid}-maxz`} type="number" step="any" bind:value={maxZ} />
        <label for={`${uid}-maxz`}>maxZ</label>
      </div>
    </div>
    <button type="button" class="small border" onclick={applyWorldBounds}>
      <i>tune</i>
      <span>worldBounds を反映</span>
    </button>

    <div class="small-text bold">地理座標境界 (bounds, 度)</div>
    <div class="bounds-grid">
      <div class="field label border small">
        <input
          id={`${uid}-minlon`}
          type="number"
          step="any"
          bind:value={minLon}
        />
        <label for={`${uid}-minlon`}>minLon</label>
      </div>
      <div class="field label border small">
        <input
          id={`${uid}-maxlon`}
          type="number"
          step="any"
          bind:value={maxLon}
        />
        <label for={`${uid}-maxlon`}>maxLon</label>
      </div>
      <div class="field label border small">
        <input
          id={`${uid}-minlat`}
          type="number"
          step="any"
          bind:value={minLat}
        />
        <label for={`${uid}-minlat`}>minLat</label>
      </div>
      <div class="field label border small">
        <input
          id={`${uid}-maxlat`}
          type="number"
          step="any"
          bind:value={maxLat}
        />
        <label for={`${uid}-maxlat`}>maxLat</label>
      </div>
    </div>
    <button type="button" class="small border" onclick={applyGeoBounds}>
      <i>check</i>
      <span>bounds を反映</span>
    </button>
  {/if}
</article>

<style>
  .ortho-card {
    display: flex;
    flex-direction: column;
    gap: 0.55rem;
    margin: 0;
    padding: 0.8rem;
  }

  .bounds-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.4rem;
  }
</style>
