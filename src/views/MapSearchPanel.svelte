<!-- Google マップ型の検索バー・カテゴリチップ・検索結果一覧パネル -->
<script lang="ts">
  import { resolveCategorySpec } from "@ankred/toolkit-machirun/layers";
  import type { MapSearchResult } from "@ankred/toolkit-machirun";
  import {
    buildSearchResultKey,
    SEARCH_CATEGORY_ORDER,
    SEARCH_CATEGORY_SPECS,
  } from "../core/mapSearch.ts";
  import type { SearchCategoryChipId } from "../core/mapSearch.ts";
  import { formatDistanceM } from "../core/navigationMonitor.ts";

  let {
    query = $bindable(""),
    activeChipId = null,
    results = [],
    onToggleChip,
    onClearSearch,
    onSelectResult,
  }: {
    query?: string;
    activeChipId?: SearchCategoryChipId | null;
    results?: readonly MapSearchResult[];
    onToggleChip?: (chipId: SearchCategoryChipId) => void;
    onClearSearch?: () => void;
    onSelectResult?: (result: MapSearchResult) => void;
  } = $props();

  const uid = $props.id();
  const hasFilter = $derived(query.trim().length > 0 || activeChipId !== null);
  const chipEntries = $derived(
    SEARCH_CATEGORY_ORDER.map((chipId) => ({
      spec: SEARCH_CATEGORY_SPECS[chipId],
      selected: activeChipId === chipId,
    })),
  );
  const resultEntries = $derived(
    results.map((item, index) => {
      const title = resolveResultTitle(item);
      return {
        key: buildSearchResultKey(item, title, index),
        item,
        title,
        catSpec: resolveCategorySpec(item.category),
      };
    }),
  );

  function resolveResultTitle(result: MapSearchResult): string {
    const props = result.feature.properties;
    const candidates = [
      props.name,
      props.BusStopName,
      props.RouteName,
      props.SpotName,
      props.StoreName,
    ];
    for (const candidate of candidates) {
      if (typeof candidate === "string" && candidate.trim().length > 0) {
        return candidate.trim();
      }
    }
    return result.layerName;
  }
</script>

<article class="border no-elevate search-panel">
  <div class="field prefix suffix border small search-field">
    <i>search</i>
    <input
      id={`${uid}-place-search`}
      name="placeSearch"
      type="search"
      aria-label="場所・施設・バス停を検索"
      placeholder="場所・施設・バス停を検索"
      bind:value={query}
    />
    {#if hasFilter}
      <button
        type="button"
        class="circle transparent small clear-btn"
        aria-label="検索条件をクリア"
        onclick={() => onClearSearch?.()}
      >
        <i>close</i>
      </button>
    {/if}
  </div>

  <div class="chip-grid" role="group" aria-label="施設カテゴリ絞り込み">
    {#each chipEntries as entry (entry.spec.id)}
      <button
        type="button"
        class={[
          "chip small category-chip",
          entry.selected ? "fill primary" : "border",
        ]}
        aria-pressed={entry.selected}
        onclick={() => onToggleChip?.(entry.spec.id)}
      >
        <i>{entry.spec.icon}</i>
        <span>{entry.spec.label}</span>
      </button>
    {/each}
  </div>

  {#if hasFilter}
    <div class="results-header small-text muted">
      <span>検索結果: {results.length} 件</span>
      {#if activeChipId === "bus-transit"}
        <span class="chip tiny primary-container no-margin">バス路線表示中</span
        >
      {/if}
    </div>

    {#if resultEntries.length > 0}
      <div class="results-list border">
        {#each resultEntries as entry (entry.key)}
          <button
            type="button"
            class="transparent result-row"
            onclick={() => onSelectResult?.(entry.item)}
          >
            <i
              class="result-icon"
              style={`color: ${entry.catSpec.defaultColor};`}
            >
              {entry.catSpec.icon}
            </i>
            <span class="result-body">
              <span class="result-title">{entry.title}</span>
              <span class="result-meta small-text muted">
                {entry.catSpec.label}
                {#if entry.item.distanceM !== undefined}
                  · {formatDistanceM(entry.item.distanceM)}
                {/if}
              </span>
            </span>
          </button>
        {/each}
      </div>
    {:else}
      <p class="small-text muted no-margin">
        該当する場所・施設が見つかりませんでした。
      </p>
    {/if}
  {:else}
    <p class="small-text muted no-margin helper-text">
      施設名やバス停を検索するか、地図上の建物を直接タップして詳細・経路案内を開けます。
    </p>
  {/if}
</article>

<style>
  .search-panel {
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
    margin: 0;
    padding: 0.75rem;
  }

  .search-field {
    margin: 0;
  }

  .clear-btn {
    position: absolute;
    inset-inline-end: 0.25rem;
    inset-block-start: 50%;
    transform: translateY(-50%);
    z-index: 11;
    margin: 0;
    pointer-events: auto;
  }

  .chip-grid {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
  }

  .category-chip {
    margin: 0;
    padding-inline: 0.6rem;
    font-size: 0.78rem;
  }

  .results-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.4rem;
    flex-wrap: wrap;
  }

  .results-list {
    display: flex;
    flex-direction: column;
    border-radius: 0.65rem;
    overflow: hidden;
    max-block-size: 19rem;
    overflow-y: auto;
  }

  .result-row {
    display: flex;
    align-items: center;
    justify-content: flex-start;
    gap: 0.55rem;
    inline-size: 100%;
    block-size: auto;
    min-block-size: 2.75rem;
    padding: 0.45rem 0.65rem;
    border-radius: 0;
    text-align: left;
    margin: 0;
    border-bottom: 1px solid var(--outline-variant);
  }

  .result-row:last-child {
    border-bottom: none;
  }

  .result-icon {
    flex-shrink: 0;
    font-size: 1.25rem;
  }

  .result-body {
    display: flex;
    flex-direction: column;
    min-inline-size: 0;
    flex: 1;
  }

  .result-title {
    font-size: 0.88rem;
    font-weight: 500;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .result-meta {
    line-height: 1.2;
  }

  .helper-text {
    line-height: 1.45;
  }

  .muted {
    opacity: 0.78;
  }
</style>
