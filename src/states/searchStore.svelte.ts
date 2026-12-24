/** 検索クエリ・カテゴリチップ・25m 量子化参照・地物詳細選択のリアクティブ Store */

import { untrack } from "svelte";
import type {
  GeoPosition,
  MapFeatureHit,
  MapSearchResult,
} from "@ankred/toolkit-machirun";
import {
  resolveQuantizedSearchReference,
  runNavigatorPlaceSearch,
  selectHighlightedSearchResults,
} from "../core/mapSearch.ts";
import type { SearchCategoryChipId } from "../core/mapSearch.ts";
import { clampCenterToBounds } from "../core/mapViewport.ts";
import { mapStore } from "./mapStore.svelte.ts";
import { routeStore } from "./routeStore.svelte.ts";

/** 横断施設検索・チップ絞り込み・地物詳細選択を一元管理する Store */
export class SearchStore {
  query = $state("");
  activeChipId = $state<SearchCategoryChipId | null>(null);
  selectedHit = $state.raw<MapFeatureHit | null>(null);

  /** 25m グリッドセル識別キー（同一セル内では下流検索の再評価を抑止） */
  readonly #referenceKey = $derived(
    resolveQuantizedSearchReference(
      routeStore.currentPosition,
      mapStore.center,
      mapStore.coordinateTransform,
    ).key,
  );

  /** 量子化キー変化時のみ更新される距離ソート基準座標 */
  readonly referencePoint = $derived.by<GeoPosition>(() => {
    void this.#referenceKey;
    return untrack(
      () =>
        resolveQuantizedSearchReference(
          routeStore.currentPosition,
          mapStore.center,
          mapStore.coordinateTransform,
        ).point,
    );
  });

  /** 現在の検索条件に対する全レイヤー横断結果 */
  readonly results = $derived<MapSearchResult[]>(
    runNavigatorPlaceSearch(
      mapStore.layers,
      this.query,
      this.activeChipId,
      this.referencePoint,
    ),
  );

  /** 地図ピン強調表示用の検索結果一覧 */
  readonly highlighted = $derived<MapSearchResult[]>(
    selectHighlightedSearchResults(this.results, this.activeChipId),
  );

  /** 検索文字列またはカテゴリチップが有効か */
  readonly isActive = $derived(
    this.query.trim().length > 0 || this.activeChipId !== null,
  );

  /** ワンタップカテゴリチップを切り替え、関連レイヤー可視性を更新する */
  toggleCategoryChip(chipId: SearchCategoryChipId): void {
    const nextId = this.activeChipId === chipId ? null : chipId;
    this.activeChipId = nextId;
    mapStore.applyChipLayerVisibility(nextId);
  }

  /** 検索文字列・カテゴリチップをクリアし、連動レイヤーを初期状態へ戻す */
  clear(): void {
    this.query = "";
    this.activeChipId = null;
    mapStore.applyChipLayerVisibility(null);
  }

  /** 検索結果へズームして詳細シートを開く */
  focusResult(result: MapSearchResult): void {
    mapStore.followPosition = false;
    this.selectedHit = {
      layerId: result.layerId,
      feature: result.feature,
      distancePx: 0,
      geometryType: result.feature.geometry.type,
    };
    mapStore.center = clampCenterToBounds(
      { lon: result.center[0], lat: result.center[1] },
      mapStore.maxBounds,
    );
    mapStore.zoom = Math.max(mapStore.zoom, 16.5);
  }
}

export const searchStore = new SearchStore();
