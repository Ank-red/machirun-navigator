<!-- Google マップ型のフローティング検索バー・カテゴリチップ・スリム検索結果ドロップダウン -->
<script lang="ts">
  import { resolveCategorySpec } from "@ankred/toolkit-machirun/layers";
  import type { MapSearchResult } from "@ankred/toolkit-machirun";
  import {
    buildSearchResultKey,
    SEARCH_CATEGORY_ORDER,
    SEARCH_CATEGORY_SPECS,
  } from "../core/mapSearch.ts";
  import type { SearchCategoryChipId } from "../core/mapSearch.ts";
  import { formatDistanceM } from "@ankred/toolkit-machirun/routing";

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

<div class="floating-search-stack">
  <div class="search-pill surface-container-high elevate">
    <i class="search-icon" aria-hidden="true">search</i>
    <input
      id={`${uid}-place-search`}
      class="search-input"
      name="placeSearch"
      type="search"
      data-place-search-input
      aria-label="場所・施設・バス停を検索"
      aria-keyshortcuts="/"
      placeholder="場所・施設・駅・バス停を検索（/ で入力）"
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

  <div class="chip-strip" role="group" aria-label="施設カテゴリ絞り込み">
    {#each chipEntries as entry (entry.spec.id)}
      <button
        type="button"
        class={[
          "chip small elevate category-chip",
          entry.selected ? "fill primary" : "surface-container-high",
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
    <div class="results-card surface-container-high elevate">
      <div class="results-header small-text muted">
        <span>検索結果: <span class="mono">{results.length}</span> 件</span>
        {#if activeChipId === "bus-transit"}
          <span class="chip tiny primary-container no-margin"
            >バス路線表示中</span
          >
        {/if}
      </div>

      {#if resultEntries.length > 0}
        <div class="results-list">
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
                    · <span class="mono"
                      >{formatDistanceM(entry.item.distanceM)}</span
                    >
                  {/if}
                </span>
              </span>
            </button>
          {/each}
        </div>
      {:else}
        <p class="small-text muted no-margin empty-text">
          該当する場所・施設が見つかりませんでした。
        </p>
      {/if}
    </div>
  {/if}
</div>

<style>
  .floating-search-stack {
    display: flex;
    flex-direction: column;
    gap: 0.45rem;
    inline-size: 100%;
    min-inline-size: 0;
  }

  .search-pill {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    block-size: 2.85rem;
    padding-inline: 0.9rem 0.35rem;
    border-radius: 9999px;
    border: 1px solid var(--outline-variant);
    pointer-events: auto;
  }

  .search-pill:focus-within {
    outline: 2px solid var(--primary);
    outline-offset: 2px;
  }

  .search-icon {
    flex-shrink: 0;
    opacity: 0.78;
    font-size: 1.25rem;
  }

  .search-input {
    flex: 1 1 auto;
    min-inline-size: 0;
    block-size: 100%;
    border: none;
    outline: none;
    background: transparent;
    color: var(--on-surface);
    font-family: var(--font);
    font-size: 0.94rem;
    padding: 0;
  }

  .search-input:focus-visible {
    outline: none;
  }

  .search-input::placeholder {
    color: var(--on-surface-variant);
    opacity: 0.85;
  }

  .clear-btn {
    flex-shrink: 0;
    margin: 0;
    --_size: 2.1rem;
  }

  .chip-strip {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    overflow-x: auto;
    padding-block-end: 0.15rem;
    pointer-events: auto;
    scrollbar-width: none;
  }

  .chip-strip::-webkit-scrollbar {
    display: none;
  }

  .category-chip {
    margin: 0;
    padding-inline: 0.65rem;
    font-size: 0.78rem;
    flex-shrink: 0;
    border: 1px solid var(--outline-variant);
  }

  .results-card {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    padding: 0.55rem 0.55rem 0.45rem;
    border-radius: 1rem;
    border: 1px solid var(--outline-variant);
    pointer-events: auto;
    max-block-size: min(22rem, 48dvh);
    overflow: hidden;
  }

  .results-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.4rem;
    padding-inline: 0.35rem;
    flex-shrink: 0;
  }

  .results-list {
    display: flex;
    flex-direction: column;
    overflow-y: auto;
    min-block-size: 0;
    border-radius: 0.65rem;
  }

  .result-row {
    display: flex;
    align-items: center;
    justify-content: flex-start;
    gap: 0.55rem;
    inline-size: 100%;
    block-size: auto;
    min-block-size: 2.75rem;
    padding: 0.45rem 0.55rem;
    border-radius: 0.65rem;
    text-align: left;
    margin: 0;
  }

  .result-row:hover {
    background-color: var(--surface-container-highest);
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
    line-height: 1.25;
  }

  .empty-text {
    padding: 0.4rem 0.35rem;
  }

  .muted {
    opacity: 0.78;
  }
</style>
