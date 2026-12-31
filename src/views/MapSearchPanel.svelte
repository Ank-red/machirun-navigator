<!-- Google マップ型のフローティング検索バー・カテゴリチップ・スリム検索結果ドロップダウン -->
<script lang="ts">
  import type { MapSearchResult } from "@ankred/toolkit-machirun";
  import { resolveCategorySpec } from "@ankred/toolkit-machirun/layers";
  import { formatDistanceM } from "@ankred/toolkit-machirun/routing";
  import { Badge, Chip, Icon, IconButton } from "aquarim/svelte";
  import {
    buildSearchResultKey,
    SEARCH_CATEGORY_ORDER,
    SEARCH_CATEGORY_SPECS,
  } from "../core/mapSearch.ts";
  import type { SearchCategoryChipId } from "../core/mapSearch.ts";

  let {
    query = $bindable(""),
    resultsCollapsed = $bindable(false),
    activeChipId = null,
    results = [],
    onToggleChip,
    onClearSearch,
    onSelectResult,
  }: {
    query?: string;
    resultsCollapsed?: boolean;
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
      props["BusStopName"],
      props["RouteName"],
      props["SpotName"],
      props["StoreName"],
      props["StationName"],
      props["SchoolName"],
      props["HospitalName"],
      props["PostOfficeName"],
      props["JinjaName"],
      props["FieldName"],
      props["Name"],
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
  <div class="search-pill">
    <span class="search-icon" aria-hidden="true">
      <Icon name="search" size="1.2rem" />
    </span>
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
      oninput={() => {
        resultsCollapsed = false;
      }}
      onfocus={() => {
        if (hasFilter) {
          resultsCollapsed = false;
        }
      }}
    />
    {#if hasFilter}
      <IconButton
        icon="close"
        size="sm"
        ariaLabel="検索条件をクリア"
        onclick={() => onClearSearch?.()}
      />
    {/if}
  </div>

  <div class="chip-strip" role="group" aria-label="施設カテゴリ絞り込み">
    {#each chipEntries as entry (entry.spec.id)}
      <span class="chip-surface">
        <Chip
          label={entry.spec.label}
          icon={entry.spec.icon}
          selected={entry.selected}
          onclick={() => onToggleChip?.(entry.spec.id)}
        />
      </span>
    {/each}
  </div>

  {#if hasFilter}
    {#if resultsCollapsed}
      <button
        type="button"
        class="results-collapsed-bar"
        aria-expanded="false"
        onclick={() => {
          resultsCollapsed = false;
        }}
      >
        <span class="aq-muted">
          検索結果: <span class="mono">{results.length}</span> 件を表示
        </span>
        <span class="collapsed-right">
          {#if activeChipId === "bus-transit"}
            <Badge value="バス路線表示中" tone="primary" />
          {/if}
          <Icon name="expand_more" size="1.15rem" />
        </span>
      </button>
    {:else}
      <div class="results-card">
        <div class="results-header">
          <span class="aq-muted">
            検索結果: <span class="mono">{results.length}</span> 件
          </span>
          <span class="collapsed-right">
            {#if activeChipId === "bus-transit"}
              <Badge value="バス路線表示中" tone="primary" />
            {/if}
            {#if resultEntries.length > 0}
              <IconButton
                icon="chevron_left"
                size="sm"
                ariaLabel="検索結果リストを折りたたむ"
                title="検索結果リストを折りたたむ"
                onclick={() => {
                  resultsCollapsed = true;
                }}
              />
            {/if}
          </span>
        </div>

        {#if resultEntries.length > 0}
          <div class="results-list">
            {#each resultEntries as entry (entry.key)}
              <button
                type="button"
                class="result-row"
                onclick={() => onSelectResult?.(entry.item)}
              >
                <span
                  class="result-icon"
                  style={`color: ${entry.catSpec.defaultColor};`}
                >
                  <Icon name={entry.catSpec.icon} size="1.2rem" />
                </span>
                <span class="result-body">
                  <span class="result-title">{entry.title}</span>
                  <span class="aq-muted result-meta">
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
          <p class="aq-muted empty-text">
            該当する場所・施設が見つかりませんでした。
          </p>
        {/if}
      </div>
    {/if}
  {/if}
</div>

<style>
  .chip-strip {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem;
    padding-block-end: 0.15rem;
    pointer-events: auto;
  }

  .chip-strip::-webkit-scrollbar {
    display: none;
  }

  .chip-surface {
    flex-shrink: 0;
    background-color: var(--surface-container-high);
    border-radius: var(--aq-radius-full);
    box-shadow: var(--aq-shadow-1);
  }

  .collapsed-right {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
  }

  .empty-text {
    margin: 0;
    padding: 0.4rem 0.35rem;
    font-size: 0.82rem;
  }

  .floating-search-stack {
    display: flex;
    flex-direction: column;
    gap: 0.45rem;
    inline-size: 100%;
    min-inline-size: 0;
  }

  .result-body {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-inline-size: 0;
  }

  .result-icon {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
  }

  .result-meta {
    font-size: 0.78rem;
    line-height: 1.25;
  }

  .result-row {
    display: flex;
    justify-content: flex-start;
    align-items: center;
    gap: 0.55rem;
    inline-size: 100%;
    min-block-size: 2.75rem;
    margin: 0;
    padding: 0.45rem 0.55rem;
    font: inherit;
    text-align: start;
    color: var(--on-surface);
    background: transparent;
    border: 0;
    border-radius: 0.65rem;
    cursor: pointer;
  }

  .result-row:hover {
    background-color: var(--surface-container-highest);
  }

  .result-title {
    overflow: hidden;
    font-size: 0.88rem;
    font-weight: 500;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .results-card {
    display: flex;
    flex: 0 1 auto;
    flex-direction: column;
    gap: 0.35rem;
    min-block-size: 0;
    max-block-size: min(22rem, 44dvh);
    padding: 0.55rem 0.55rem 0.45rem;
    overflow: hidden;
    background-color: var(--surface-container-high);
    border: 1px solid var(--outline-variant);
    border-radius: 1rem;
    box-shadow: var(--aq-shadow-2);
    pointer-events: auto;
  }

  .results-collapsed-bar {
    display: flex;
    flex-shrink: 0;
    justify-content: space-between;
    align-items: center;
    gap: 0.5rem;
    inline-size: 100%;
    padding: 0.45rem 0.85rem;
    font: inherit;
    font-size: 0.82rem;
    color: var(--on-surface);
    background-color: var(--surface-container-high);
    border: 1px solid var(--outline-variant);
    border-radius: var(--aq-radius-full);
    box-shadow: var(--aq-shadow-2);
    cursor: pointer;
    pointer-events: auto;
  }

  .results-collapsed-bar:hover {
    background-color: var(--surface-container-highest);
  }

  .results-header {
    display: flex;
    flex-shrink: 0;
    justify-content: space-between;
    align-items: center;
    gap: 0.4rem;
    padding-inline: 0.35rem;
    font-size: 0.8rem;
  }

  .results-list {
    display: flex;
    flex-direction: column;
    min-block-size: 0;
    overflow-y: auto;
    border-radius: 0.65rem;
  }

  .search-icon {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    color: var(--on-surface-variant);
  }

  .search-input {
    flex: 1 1 auto;
    min-inline-size: 0;
    block-size: 100%;
    padding: 0;
    font-family: var(--aq-font-sans);
    font-size: 0.92rem;
    color: var(--on-surface);
    background: transparent;
    border: none;
    outline: none;
  }

  .search-input:focus-visible {
    outline: none;
  }

  .search-input::-webkit-search-cancel-button,
  .search-input::-webkit-search-decoration {
    margin: 0;
    -webkit-appearance: none;
    appearance: none;
  }

  .search-input::placeholder {
    color: var(--on-surface-variant);
    opacity: 0.85;
  }

  .search-pill {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    gap: 0.45rem;
    block-size: 2.85rem;
    padding-inline: 0.85rem 0.35rem;
    background-color: var(--surface-container-high);
    border: 1px solid var(--outline-variant);
    border-radius: var(--aq-radius-full);
    box-shadow: var(--aq-shadow-2);
    pointer-events: auto;
  }

  .search-pill:focus-within {
    outline: 2px solid var(--primary);
    outline-offset: 2px;
  }

  @media (max-width: 759.98px) {
    .chip-strip {
      flex-wrap: nowrap;
      overflow-x: auto;
      scroll-snap-type: x proximity;
      scrollbar-width: none;
    }

    .chip-surface {
      scroll-snap-align: start;
    }
  }
</style>
