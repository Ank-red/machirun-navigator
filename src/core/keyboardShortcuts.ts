/** アプリ共通キーボードショートカット（設定開閉・検索フォーカス・段階的閉じ）の判定モジュール */

import { isEditableTarget as isAquarimEditableTarget } from "aquarim";

const EDITABLE_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT"]);
const NON_TEXT_INPUT_TYPES = new Set([
  "button",
  "checkbox",
  "color",
  "file",
  "hidden",
  "image",
  "radio",
  "range",
  "reset",
  "submit",
]);

interface TargetLike {
  readonly tagName?: unknown;
  readonly isContentEditable?: unknown;
  readonly getAttribute?: ((name: string) => string | null) | undefined;
  readonly closest?: ((selector: string) => unknown) | undefined;
}

/**
 * イベント発生元要素がテキスト入力等の編集可能要素かどうかを判定する
 *
 * @param target イベント発生元要素
 */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== "object") {
    return false;
  }
  const el = target as unknown as TargetLike;
  if (el.isContentEditable === true) {
    return true;
  }
  if (typeof el.tagName === "string") {
    const tag = el.tagName.toUpperCase();
    if (tag === "INPUT") {
      const typeAttr = (el.getAttribute?.("type") ?? "").toLowerCase();
      return !NON_TEXT_INPUT_TYPES.has(typeAttr);
    }
    if (EDITABLE_TAGS.has(tag)) {
      return true;
    }
  }
  if (typeof el.getAttribute === "function") {
    const attr = el.getAttribute("contenteditable");
    if (attr !== null && attr.toLowerCase() !== "false") {
      return true;
    }
    const role = (el.getAttribute("role") ?? "").toLowerCase();
    if (role === "textbox" || role === "searchbox" || role === "combobox") {
      return true;
    }
  }
  if (typeof el.closest === "function") {
    const ancestor = el.closest(
      'input, textarea, select, [contenteditable]:not([contenteditable="false"])',
    );
    if (ancestor) {
      return true;
    }
  }
  return isAquarimEditableTarget(target);
}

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
  /** 既に下位要素で処理済みか（省略時は `false` 扱い） */
  readonly defaultPrevented?: boolean;
  /** IME 変換中フラグ（省略時は `false` 扱い） */
  readonly isComposing?: boolean;
  /** イベント発生元要素 */
  readonly target: EventTarget | null;
}

/** ショートカット判定時の画面状態スナップショット */
export interface ShortcutContextState {
  /** 設定ダイアログが開いているか */
  readonly settingsOpen: boolean;
  /** 設定ダイアログを閉じることが許可されているか（更新適用中は `false`、省略時は `true`） */
  readonly settingsDismissible?: boolean;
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

function hasNoModifiers(event: ShortcutKeyInput): boolean {
  return !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey;
}

function resolveEscapeShortcutAction(
  state: ShortcutContextState,
): KeyboardShortcutAction {
  if (state.settingsOpen) {
    return state.settingsDismissible === false
      ? { type: "none" }
      : { type: "close-settings" };
  }
  if (state.selectedHitOpen) return { type: "close-detail" };
  if (state.drawerOpen) return { type: "close-drawer" };
  if (state.searchActive) return { type: "clear-search" };
  if (state.searchInputFocused) return { type: "blur-search" };
  return { type: "none" };
}

/**
 * キーイベントと現在の UI 状態から実行すべきショートカットアクションを純粋に決定する
 *
 * - `defaultPrevented` または IME 変換中は無視する
 * - `Ctrl+,` / `Meta+,`: 設定ダイアログの開閉トグル
 * - `/`: 入力欄外かつ設定ダイアログ閉時のみ検索欄へフォーカス
 * - `Escape`: 設定 → 地物詳細 → ドロワー → 検索条件クリア → 検索フォーカス解除の順で最前面 1 層だけ閉じる
 */
export function resolveGlobalShortcutAction(
  event: ShortcutKeyInput,
  state: ShortcutContextState,
): KeyboardShortcutAction {
  if (event.defaultPrevented || event.isComposing) {
    return { type: "none" };
  }

  if (
    event.key === "," &&
    (event.ctrlKey || event.metaKey) &&
    !event.altKey &&
    !event.shiftKey
  ) {
    if (state.settingsOpen && state.settingsDismissible === false) {
      return { type: "none" };
    }
    return { type: "toggle-settings" };
  }

  if (event.key === "/" && hasNoModifiers(event)) {
    if (state.settingsOpen || isEditableTarget(event.target)) {
      return { type: "none" };
    }
    return { type: "focus-search" };
  }

  if (event.key === "Escape" && hasNoModifiers(event)) {
    return resolveEscapeShortcutAction(state);
  }

  return { type: "none" };
}
