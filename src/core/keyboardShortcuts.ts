/** アプリ共通キーボードショートカット（設定開閉・検索フォーカス・段階的閉じ）の判定モジュール */

/** 編集可能な入力要素として扱う HTML タグ名一覧 */
const EDITABLE_TAG_NAMES: ReadonlySet<string> = new Set([
  "INPUT",
  "TEXTAREA",
  "SELECT",
]);

/** キーイベント入力の最小契約（ブラウザ `KeyboardEvent` と互換） */
export interface ShortcutKeyInput {
  /** 押下されたキー識別子（`KeyboardEvent.key`） */
  readonly key: string;
  /** Ctrl キー同時押下状態 */
  readonly ctrlKey: boolean;
  /** Meta（Command）キー同時押下状態 */
  readonly metaKey: boolean;
  /** Alt キー同時押下状態 */
  readonly altKey: boolean;
  /** Shift キー同時押下状態 */
  readonly shiftKey: boolean;
  /** IME 変換中フラグ（省略時は `false` 扱い） */
  readonly isComposing?: boolean;
  /** イベント発生元要素 */
  readonly target: EventTarget | null;
}

/** ショートカット判定時の画面状態スナップショット */
export interface ShortcutContextState {
  /** 設定ダイアログが開いているか */
  readonly settingsOpen: boolean;
  /** 地図地物の詳細シートが開いているか */
  readonly selectedHitOpen: boolean;
  /** 左側の補助ドロワーが開いているか */
  readonly drawerOpen: boolean;
  /** 検索文字列またはカテゴリチップが有効か */
  readonly searchActive: boolean;
  /** 検索入力欄にフォーカスがあるか */
  readonly searchInputFocused: boolean;
}

/** グローバルキーボードショートカットの解決アクション（Discriminated Union） */
export type KeyboardShortcutAction =
  | { readonly type: "toggle-settings" }
  | { readonly type: "focus-search" }
  | { readonly type: "close-settings" }
  | { readonly type: "close-detail" }
  | { readonly type: "close-drawer" }
  | { readonly type: "clear-search" }
  | { readonly type: "blur-search" }
  | { readonly type: "none" };

/**
 * イベント発生元がテキスト入力などの編集可能要素か判定する
 *
 * @param target 判定対象の `EventTarget`
 * @returns `input` / `textarea` / `select` または `contenteditable` 要素内であれば `true`
 */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== "object") {
    return false;
  }

  const candidate = target as {
    readonly tagName?: unknown;
    readonly isContentEditable?: unknown;
    readonly getAttribute?: (name: string) => string | null;
    readonly closest?: (selector: string) => unknown;
  };

  if (
    typeof candidate.tagName === "string" &&
    EDITABLE_TAG_NAMES.has(candidate.tagName.toUpperCase())
  ) {
    return true;
  }

  if (candidate.isContentEditable === true) {
    return true;
  }

  if (typeof candidate.getAttribute === "function") {
    const attr = candidate.getAttribute("contenteditable");
    if (attr !== null && attr.toLowerCase() !== "false") {
      return true;
    }
  }

  if (typeof candidate.closest === "function") {
    return Boolean(
      candidate.closest('[contenteditable]:not([contenteditable="false"])'),
    );
  }

  return false;
}

/**
 * キーイベントと現在の UI 状態から実行すべきショートカットアクションを純粋に決定する
 *
 * - `Ctrl+,` / `Meta+,`: 設定ダイアログの開閉トグル
 * - `/`: 入力欄外かつ設定ダイアログ閉時のみ検索欄へフォーカス
 * - `Escape`: 設定 → 地物詳細 → ドロワー → 検索条件クリア → 検索フォーカス解除の順で最前面 1 層だけ閉じる
 *
 * @param event キーイベント入力
 * @param state 現在の画面状態
 * @returns 実行対象のアクション
 */
export function resolveGlobalShortcutAction(
  event: ShortcutKeyInput,
  state: ShortcutContextState,
): KeyboardShortcutAction {
  if (event.isComposing) {
    return { type: "none" };
  }

  if (
    event.key === "," &&
    (event.ctrlKey || event.metaKey) &&
    !event.altKey &&
    !event.shiftKey
  ) {
    return { type: "toggle-settings" };
  }

  if (
    event.key === "/" &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey &&
    !event.shiftKey
  ) {
    if (state.settingsOpen || isEditableTarget(event.target)) {
      return { type: "none" };
    }
    return { type: "focus-search" };
  }

  if (
    event.key === "Escape" &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey &&
    !event.shiftKey
  ) {
    if (state.settingsOpen) {
      return { type: "close-settings" };
    }
    if (state.selectedHitOpen) {
      return { type: "close-detail" };
    }
    if (state.drawerOpen) {
      return { type: "close-drawer" };
    }
    if (state.searchActive) {
      return { type: "clear-search" };
    }
    if (state.searchInputFocused) {
      return { type: "blur-search" };
    }
  }

  return { type: "none" };
}
