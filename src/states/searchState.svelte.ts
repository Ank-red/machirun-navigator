/** 検索クエリ・カテゴリチップ・25m 量子化参照・地物詳細選択のリアクティブ状態管理 */

import type {
  GeoPosition,
  MapFeatureHit,
  MapSearchResult,
} from "@ankred/toolkit-machirun";
import { untrack } from "svelte";
import type { SearchCategoryChipId } from "../core/mapSearch.ts";
import {
  resolveQuantizedSearchReference,
  resolveSelectedFeatureHit,
  runNavigatorPlaceSearch,
  SEARCH_CATEGORY_SPECS,
  selectHighlightedSearchResults,
} from "../core/mapSearch.ts";
import { clampCenterToBounds } from "../core/mapViewport.ts";
import { mapState } from "./mapState.svelte.ts";
import { routeState } from "./routeState.svelte.ts";

/** 横断施設検索・チップ絞り込み・地物詳細選択を一元管理する状態クラス */
class SearchState {
  query = $state("");
  activeChipId = $state<SearchCategoryChipId | null>(null);
  selectedHit = $state.raw<MapFeatureHit | null>(null);
  resultsCollapsed = $state(false);
  #chipBaselineVisibility: Map<string, boolean> | null = null;

  /** 25m グリッドセル識別キー（同一セル内では下流検索の再評価を抑止） */
  readonly #referenceKey = $derived(
    resolveQuantizedSearchReference(
      routeState.currentPosition,
      mapState.center,
      mapState.coordinateTransform,
    ).key,
  );

  /** 量子化キー変化時のみ更新される距離ソート基準座標 */
  readonly referencePoint = $derived.by<GeoPosition>(() => {
    void this.#referenceKey;
    return untrack(
      () =>
        resolveQuantizedSearchReference(
          routeState.currentPosition,
          mapState.center,
          mapState.coordinateTransform,
        ).point,
    );
  });

  /** 現在の検索条件に対する全レイヤー横断結果 */
  readonly results = $derived<MapSearchResult[]>(
    runNavigatorPlaceSearch(
      mapState.layers,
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

  /** ワンタップカテゴリチップを切り替え、手動表示設定を保護しつつ関連レイヤー可視性を更新する */
  toggleCategoryChip(chipId: SearchCategoryChipId): void {
    const nextId = this.activeChipId === chipId ? null : chipId;
    const prevToggles = this.activeChipId
      ? (SEARCH_CATEGORY_SPECS[this.activeChipId].toggleLayerCategories ?? [])
      : [];
    const nextToggles = nextId
      ? (SEARCH_CATEGORY_SPECS[nextId].toggleLayerCategories ?? [])
      : [];

    if (prevToggles.length === 0 && nextToggles.length > 0) {
      this.#saveChipBaselineVisibility();
    }

    this.activeChipId = nextId;
    this.resultsCollapsed = false;

    if (nextToggles.length > 0) {
      mapState.applyChipLayerVisibility(nextId);
    } else if (prevToggles.length > 0) {
      this.#restoreChipBaselineVisibility();
    }
  }

  /** 検索文字列・カテゴリチップをクリアし、チップ連動前のユーザー手動レイヤー表示状態を復元する */
  clear(): void {
    const hadToggledChip =
      this.activeChipId !== null &&
      (SEARCH_CATEGORY_SPECS[this.activeChipId].toggleLayerCategories?.length ??
        0) > 0;
    this.query = "";
    this.activeChipId = null;
    this.resultsCollapsed = false;
    if (hadToggledChip) {
      this.#restoreChipBaselineVisibility();
    }
  }

  /** 地図クリックによる地物選択を反映する（非表示の入口アンカーは対象施設へ解決） */
  selectMapHit(hit: MapFeatureHit | null): void {
    this.selectedHit = resolveSelectedFeatureHit(hit, mapState.layers);
    if (this.selectedHit && this.isActive) {
      this.resultsCollapsed = true;
    }
  }

  /** 検索結果へズームして詳細シートを開き、結果ドロップダウンを折りたたんで地図を露出する */
  focusResult(result: MapSearchResult): void {
    mapState.followPosition = false;
    this.resultsCollapsed = true;
    this.selectedHit = {
      layerId: result.layerId,
      feature: result.feature,
      distancePx: 0,
      geometryType: result.feature.geometry.type,
    };
    mapState.center = clampCenterToBounds(
      { lon: result.center[0], lat: result.center[1] },
      mapState.maxBounds,
    );
    mapState.zoom = Math.max(mapState.zoom, 16.5);
  }

  #saveChipBaselineVisibility(): void {
    const snapshot = new Map<string, boolean>();
    for (const layer of mapState.layers) {
      snapshot.set(layer.entry.id, layer.visible);
    }
    this.#chipBaselineVisibility = snapshot;
  }

  #restoreChipBaselineVisibility(): void {
    const baseline = this.#chipBaselineVisibility;
    this.#chipBaselineVisibility = null;
    if (!baseline) {
      mapState.applyChipLayerVisibility(null);
      return;
    }
    for (const layer of mapState.layers) {
      const saved = baseline.get(layer.entry.id);
      if (saved !== undefined && layer.visible !== saved) {
        mapState.setLayerVisible(layer.entry.id, saved);
      }
    }
  }
}

/** アプリ全体で共有する施設検索状態シングルトン */
export const searchState = new SearchState();
