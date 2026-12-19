<!-- カテゴリ別／レイヤー別 ON/OFF・地物検索・ローカル追加読込・背景タイル設定パネル -->
<script lang="ts">
  import { listOrderedCategorySpecs } from "../core/layerCatalog.ts";
  import type { LayerCategoryId } from "../core/types.ts";
  import {
    addLocalGeoJsonFiles,
    getFilteredSearchHits,
    navState,
    setCategoryVisible,
    setLocalOverlayImage,
    setXyzTileTemplate,
    toggleLayerVisible,
  } from "../states/navigatorState.svelte.ts";

  interface Props {
    onSelectFeature?: () => void;
  }

  const { onSelectFeature }: Props = $props();
  const categories = listOrderedCategorySpecs();
  const categoryGroups = $derived(
    categories
      .map((spec) => ({
        spec,
        items: navState.layers.filter((l) => l.category === spec.id),
      }))
      .filter((group) => group.items.length > 0),
  );
  const searchHits = $derived(getFilteredSearchHits(20));

  let uploadNotice = $state("");
  let tileUrlInput = $state("");
  let expandedCategories = $state<Record<string, boolean>>(
    Object.fromEntries(
      categories.map((spec) => [spec.id, spec.defaultVisible]),
    ),
  );

  function toggleCategoryExpanded(id: string): void {
    expandedCategories[id] = !expandedCategories[id];
  }

  function layersInCategory(category: LayerCategoryId) {
    return navState.layers.filter((l) => l.category === category);
  }

  function isCategoryAnyVisible(category: LayerCategoryId): boolean {
    return layersInCategory(category).some((l) => l.visible);
  }

  async function handleGeoJsonUpload(ev: Event): Promise<void> {
    const input = ev.currentTarget as HTMLInputElement;
    if (!input.files || input.files.length === 0) return;
    const count = await addLocalGeoJsonFiles(input.files);
    uploadNotice = `${count} 件のローカルレイヤーを追加しました。`;
    input.value = "";
  }

  function handleOverlayImageUpload(ev: Event): void {
    const input = ev.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    setLocalOverlayImage(file, {
      minLon: 135.97,
      maxLon: 136.01,
      minLat: 35.99,
      maxLat: 36.01,
    });
    uploadNotice = `背景画像「${file.name}」を適用しました。`;
    input.value = "";
  }
</script>

<article class="surface-container panel-card">
  <div class="field label prefix border small">
    <i>search</i>
    <input
      id="nav-search-input"
      type="search"
      bind:value={navState.searchQuery}
      placeholder=" "
    />
    <label for="nav-search-input">停留所・施設・店舗を検索</label>
  </div>

  {#if searchHits.length > 0}
    <ul class="list border hit-list">
      {#each searchHits as hit (hit.feature.id)}
        <li>
          <button
            type="button"
            class="transparent hit-button"
            onclick={() => {
              navState.selected = hit;
              onSelectFeature?.();
            }}
          >
            <div class="max left-align">
              <div>{hit.feature.label}</div>
              <small class="secondary-text">{hit.layerLabel}</small>
            </div>
            <i>chevron_right</i>
          </button>
        </li>
      {/each}
    </ul>
  {/if}

  {#if navState.errorMessage}
    <p class="error-text small-text">{navState.errorMessage}</p>
  {/if}

  <div class="layer-groups">
    {#each categoryGroups as { spec, items } (spec.id)}
      <section class="cat-group">
        <div class="cat-header">
          <label class="checkbox max cat-checkbox">
            <input
              type="checkbox"
              checked={isCategoryAnyVisible(spec.id)}
              onchange={(ev) =>
                setCategoryVisible(
                  spec.id,
                  (ev.currentTarget as HTMLInputElement).checked,
                )}
            />
            <span>
              <i style={`color:${spec.color}`}>{spec.icon}</i>
              {spec.label} ({items.length})
            </span>
          </label>
          <button
            type="button"
            class="circle transparent small"
            aria-expanded={Boolean(expandedCategories[spec.id])}
            aria-label={`${spec.label}のレイヤーを${expandedCategories[spec.id] ? "折りたたむ" : "展開する"}`}
            onclick={() => toggleCategoryExpanded(spec.id)}
          >
            <i>{expandedCategories[spec.id] ? "expand_less" : "expand_more"}</i>
          </button>
        </div>
        {#if expandedCategories[spec.id]}
          <div class="layer-items">
            {#each items as layer (layer.id)}
              <label class="checkbox layer-row">
                <input
                  type="checkbox"
                  checked={layer.visible}
                  onchange={() => toggleLayerVisible(layer.id)}
                />
                <span>
                  <span class="color-dot" style={`background:${layer.color}`}
                  ></span>
                  {layer.label} ({layer.features.length})
                </span>
              </label>
            {/each}
          </div>
        {/if}
      </section>
    {/each}
  </div>

  <hr class="small" />

  <label class="switch">
    <input type="checkbox" bind:checked={navState.showGrid} />
    <span>経緯度グリッド表示</span>
  </label>

  <div class="field middle-align">
    <span class="small-text">背景画像不透明度</span>
    <label class="slider tiny max">
      <input
        type="range"
        min="0"
        max="1"
        step="0.05"
        bind:value={navState.tileOpacity}
      />
      <span></span>
    </label>
  </div>

  <div class="row wrap-actions">
    <label class="button small border">
      <i>upload_file</i>
      <span>GeoJSON追加</span>
      <input
        type="file"
        accept=".json,.geojson"
        multiple
        hidden
        onchange={handleGeoJsonUpload}
      />
    </label>
    <label class="button small border">
      <i>image</i>
      <span>背景画像</span>
      <input
        type="file"
        accept="image/png,image/webp,image/avif,image/jpeg"
        hidden
        onchange={handleOverlayImageUpload}
      />
    </label>
  </div>

  <div class="field label border small">
    <input
      id="nav-tile-url-input"
      type="url"
      bind:value={tileUrlInput}
      placeholder=" "
    />
    <label for="nav-tile-url-input">XYZ タイル URL（任意）</label>
  </div>
  <button
    type="button"
    class="small responsive border"
    onclick={() => setXyzTileTemplate(tileUrlInput)}
  >
    タイル設定を反映
  </button>

  {#if uploadNotice}
    <p class="small-text primary-text">{uploadNotice}</p>
  {/if}
</article>

<style>
  .panel-card {
    display: flex;
    flex-direction: column;
    gap: 0.65rem;
    padding: 0.85rem;
    max-block-size: calc(100dvh - 5.5rem);
    overflow-y: auto;
  }

  .panel-card > :global(*) {
    flex-shrink: 0;
  }

  .hit-list {
    display: block;
    flex: 0 0 auto;
    max-block-size: 160px;
    overflow-y: auto;
    border-radius: 0.5rem;
    padding: 0;
    margin: 0;
  }

  .hit-list li {
    list-style: none;
    margin: 0;
    padding: 0;
  }

  .hit-button {
    inline-size: 100%;
    justify-content: space-between;
  }

  .layer-groups {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
  }

  .cat-header {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    padding-block: 0.15rem;
  }

  .cat-checkbox {
    font-weight: 600;
    min-inline-size: 0;
  }

  .layer-items {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    padding-inline-start: 1.25rem;
    padding-block: 0.2rem;
  }

  .layer-row {
    font-size: 0.88rem;
  }

  .color-dot {
    display: inline-block;
    inline-size: 0.65rem;
    block-size: 0.65rem;
    border-radius: 50%;
    margin-inline-end: 0.35rem;
  }

  .wrap-actions {
    flex-wrap: wrap;
    gap: 0.4rem;
  }
</style>
