<!-- aquarim 標準部品（TextInput / Chip / Card / Button / Badge）で構成したフローティング検索パネル -->
<script lang="ts">
  import type { MapSearchResult } from "@ankred/toolkit-machirun";
  import { resolveCategorySpec } from "@ankred/toolkit-machirun/layers";
  import { formatDistanceM } from "@ankred/toolkit-machirun/routing";
  import { Badge, Button, Card, Chip, Icon, TextInput } from "aquarim/svelte";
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

<div class="aq-stack aq-gap-2 search-stack">
  <div
    id="navigator-search-host"
    class="search-box-surface"
    onfocusin={() => {
      if (hasFilter) {
        resultsCollapsed = false;
      }
    }}
  >
    <TextInput
      type="search"
      searchLandmark={true}
      bind:value={query}
      ariaLabel="場所・施設・バス停を検索"
      placeholder="場所・施設・駅・バス停を検索 (/)"
      onInput={() => {
        resultsCollapsed = false;
      }}
      onClear={() => onClearSearch?.()}
    />
  </div>

  <div class="chip-strip" role="group" aria-label="施設カテゴリ絞り込み">
    {#each chipEntries as entry (entry.spec.id)}
      <span class="chip-surface">
        <Chip
          label={entry.spec.label}
          icon={entry.spec.icon}
          selected={entry.selected}
          onClick={() => onToggleChip?.(entry.spec.id)}
        />
      </span>
    {/each}
    {#if activeChipId !== null && query.trim().length === 0}
      <span class="chip-surface">
        <Chip
          label="クリア"
          icon="close"
          tone="secondary"
          onClick={() => onClearSearch?.()}
        />
      </span>
    {/if}
  </div>

  {#if hasFilter}
    {#if resultsCollapsed}
      <div class="results-collapsed-surface">
        <Button
          variant="elevated"
          size="sm"
          icon="search"
          trailingIcon="expand_more"
          full={true}
          onClick={() => {
            resultsCollapsed = false;
          }}
        >
          検索結果 {results.length} 件を表示
        </Button>
      </div>
    {:else}
      <div class="results-surface">
        <Card
          variant="elevated"
          title={`検索結果 ${results.length} 件`}
          icon="search"
        >
          {#snippet headerActions()}
            <div class="aq-cluster aq-gap-1">
              {#if activeChipId === "bus-transit"}
                <Badge value="バス路線" tone="primary" />
              {/if}
              {#if resultEntries.length > 0}
                <Button
                  icon="expand_more"
                  size="sm"
                  ariaLabel="検索結果リストを折りたたむ"
                  title="折りたたむ"
                  onClick={() => {
                    resultsCollapsed = true;
                  }}
                />
              {/if}
              <Button
                icon="close"
                size="sm"
                ariaLabel="検索条件をクリア"
                title="クリア"
                onClick={() => onClearSearch?.()}
              />
            </div>
          {/snippet}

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
                    <span class="aq-truncate result-title">{entry.title}</span>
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
        </Card>
      </div>
    {/if}
  {/if}
</div>

<style>
  .chip-strip {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--aq-space-1);
  }

  .chip-strip::-webkit-scrollbar {
    display: none;
  }

  .chip-surface {
    flex-shrink: 0;
    background-color: var(--surface-container-low);
    border-radius: var(--aq-radius-sm);
    box-shadow: var(--aq-shadow-1);
  }

  .empty-text {
    margin: 0;
    font-size: 0.84rem;
  }

  .result-body {
    display: flex;
    flex: 1 1 auto;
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
    line-height: 1.3;
  }

  .result-row {
    display: flex;
    justify-content: flex-start;
    align-items: center;
    gap: var(--aq-space-2);
    inline-size: 100%;
    min-block-size: var(--aq-control-min-h-md);
    margin: 0;
    padding: var(--aq-space-2);
    text-align: start;
    color: var(--on-surface);
    background: transparent;
    border: 0;
    border-radius: var(--aq-radius-md);
    cursor: pointer;
  }

  @media (hover: hover) {
    .result-row:hover {
      background-color: var(--aq-hover-overlay);
    }
  }

  .result-title {
    font-size: 0.88rem;
    font-weight: 600;
  }

  .results-collapsed-surface {
    align-self: flex-start;
  }

  .results-list {
    display: flex;
    flex-direction: column;
    max-block-size: min(17rem, 36dvh);
    margin-inline: calc(var(--aq-space-1) * -1);
    padding-inline: var(--aq-space-1);
    overflow-y: auto;
  }

  .results-surface :global(.aq-card) {
    background-color: var(--surface-container);
    box-shadow: var(--aq-shadow-2);
  }

  .search-box-surface :global(.aq-input-box) {
    background-color: var(--surface-container);
    box-shadow: var(--aq-shadow-2);
  }

  .search-stack {
    inline-size: 100%;
    min-inline-size: 0;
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
