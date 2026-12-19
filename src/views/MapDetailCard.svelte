<!-- 選択中の地物（停留所・路線・施設・店舗）の詳細情報カード -->
<script lang="ts">
  import type { SelectedFeatureRef } from "../core/types.ts";

  interface Props {
    selected: SelectedFeatureRef;
    onClose: () => void;
  }

  const { selected, onClose }: Props = $props();

  const entries = $derived(
    Object.entries(selected.feature.properties).filter(
      ([, v]) => v !== null && String(v).trim().length > 0,
    ),
  );
</script>

<article class="surface-container-high detail-card">
  <div class="row no-space middle-align">
    <div class="max">
      <div class="small-text secondary-text">{selected.layerLabel}</div>
      <h6 class="detail-title">{selected.feature.label}</h6>
    </div>
    <button
      type="button"
      class="circle transparent small"
      aria-label="閉じる"
      onclick={onClose}
    >
      <i>close</i>
    </button>
  </div>

  {#if entries.length > 0}
    <dl class="detail-props">
      {#each entries as [key, value] (key)}
        <dt>{key}</dt>
        <dd>{String(value)}</dd>
      {/each}
    </dl>
  {/if}
</article>

<style>
  .detail-card {
    padding: 0.75rem 0.9rem;
    border-radius: 0.75rem;
    border: 1px solid var(--outline-variant);
    max-block-size: 220px;
    overflow-y: auto;
  }

  .detail-title {
    margin: 0;
    line-height: 1.3;
  }

  .detail-props {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: 0.2rem 0.75rem;
    margin: 0.5rem 0 0;
    font-size: 0.82rem;
  }

  .detail-props dt {
    color: var(--on-surface-variant);
    font-weight: 600;
  }

  .detail-props dd {
    margin: 0;
    overflow-wrap: anywhere;
  }
</style>
