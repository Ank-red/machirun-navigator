/** アプリ共通キーボードショートカット（Ctrl+, / Meta+, / '/' / Escape）および ARIA 属性の単体テスト */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  isEditableTarget,
  resolveGlobalShortcutAction,
} from "../src/core/keyboardShortcuts.ts";
import type {
  ShortcutContextState,
  ShortcutKeyInput,
} from "../src/core/keyboardShortcuts.ts";

const REPO_ROOT = resolve(import.meta.dir, "..");

const BASE_STATE: ShortcutContextState = {
  settingsOpen: false,
  selectedHitOpen: false,
  drawerOpen: false,
  searchActive: false,
  searchInputFocused: false,
};

function makeKeyEvent(
  overrides: Partial<ShortcutKeyInput> & { readonly key: string },
): ShortcutKeyInput {
  return {
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    isComposing: false,
    target: null,
    ...overrides,
  };
}

describe("isEditableTarget", () => {
  test("input / textarea / select / contenteditable を編集可能要素として判定する", () => {
    expect(
      isEditableTarget({ tagName: "INPUT" } as unknown as EventTarget),
    ).toBe(true);
    expect(
      isEditableTarget({ tagName: "textarea" } as unknown as EventTarget),
    ).toBe(true);
    expect(
      isEditableTarget({ tagName: "SELECT" } as unknown as EventTarget),
    ).toBe(true);
    expect(
      isEditableTarget({
        tagName: "DIV",
        isContentEditable: true,
      } as unknown as EventTarget),
    ).toBe(true);
    expect(
      isEditableTarget({
        tagName: "SPAN",
        getAttribute: (name: string) =>
          name === "contenteditable" ? "plaintext-only" : null,
      } as unknown as EventTarget),
    ).toBe(true);
    expect(
      isEditableTarget({
        tagName: "SPAN",
        closest: () => ({}),
      } as unknown as EventTarget),
    ).toBe(true);
  });

  test("通常要素・contenteditable='false'・null は非編集要素と判定する", () => {
    expect(isEditableTarget(null)).toBe(false);
    expect(
      isEditableTarget({
        tagName: "DIV",
        isContentEditable: false,
        getAttribute: () => "false",
        closest: () => null,
      } as unknown as EventTarget),
    ).toBe(false);
    expect(
      isEditableTarget({
        tagName: "BUTTON",
      } as unknown as EventTarget),
    ).toBe(false);
  });
});

describe("resolveGlobalShortcutAction", () => {
  test("Ctrl+, および Meta+, は設定開閉トグルへ解決し、Shift/Alt 併用や IME 変換中は無視する", () => {
    expect(
      resolveGlobalShortcutAction(
        makeKeyEvent({ key: ",", ctrlKey: true }),
        BASE_STATE,
      ),
    ).toEqual({ type: "toggle-settings" });

    expect(
      resolveGlobalShortcutAction(makeKeyEvent({ key: ",", metaKey: true }), {
        ...BASE_STATE,
        settingsOpen: true,
      }),
    ).toEqual({ type: "toggle-settings" });

    expect(
      resolveGlobalShortcutAction(
        makeKeyEvent({ key: ",", ctrlKey: true, shiftKey: true }),
        BASE_STATE,
      ),
    ).toEqual({ type: "none" });

    expect(
      resolveGlobalShortcutAction(
        makeKeyEvent({ key: ",", ctrlKey: true, altKey: true }),
        BASE_STATE,
      ),
    ).toEqual({ type: "none" });

    expect(
      resolveGlobalShortcutAction(
        makeKeyEvent({ key: ",", ctrlKey: true, isComposing: true }),
        BASE_STATE,
      ),
    ).toEqual({ type: "none" });
  });

  test("'/' は入力要素外かつ設定ダイアログ閉時のみ検索フォーカスへ解決する", () => {
    expect(
      resolveGlobalShortcutAction(makeKeyEvent({ key: "/" }), BASE_STATE),
    ).toEqual({ type: "focus-search" });

    expect(
      resolveGlobalShortcutAction(
        makeKeyEvent({
          key: "/",
          target: { tagName: "INPUT" } as unknown as EventTarget,
        }),
        BASE_STATE,
      ),
    ).toEqual({ type: "none" });

    expect(
      resolveGlobalShortcutAction(
        makeKeyEvent({
          key: "/",
          target: {
            tagName: "DIV",
            isContentEditable: true,
          } as unknown as EventTarget,
        }),
        BASE_STATE,
      ),
    ).toEqual({ type: "none" });

    expect(
      resolveGlobalShortcutAction(makeKeyEvent({ key: "/" }), {
        ...BASE_STATE,
        settingsOpen: true,
      }),
    ).toEqual({ type: "none" });

    expect(
      resolveGlobalShortcutAction(
        makeKeyEvent({ key: "/", ctrlKey: true }),
        BASE_STATE,
      ),
    ).toEqual({ type: "none" });
  });

  test("Escape は設定 → 詳細 → ドロワー → 検索条件クリア → 検索フォーカス解除の順で 1 層ずつ閉じる", () => {
    const escape = makeKeyEvent({ key: "Escape" });

    expect(
      resolveGlobalShortcutAction(escape, {
        settingsOpen: true,
        selectedHitOpen: true,
        drawerOpen: true,
        searchActive: true,
        searchInputFocused: true,
      }),
    ).toEqual({ type: "close-settings" });

    expect(
      resolveGlobalShortcutAction(escape, {
        settingsOpen: false,
        selectedHitOpen: true,
        drawerOpen: true,
        searchActive: true,
        searchInputFocused: true,
      }),
    ).toEqual({ type: "close-detail" });

    expect(
      resolveGlobalShortcutAction(escape, {
        settingsOpen: false,
        selectedHitOpen: false,
        drawerOpen: true,
        searchActive: true,
        searchInputFocused: true,
      }),
    ).toEqual({ type: "close-drawer" });

    expect(
      resolveGlobalShortcutAction(escape, {
        settingsOpen: false,
        selectedHitOpen: false,
        drawerOpen: false,
        searchActive: true,
        searchInputFocused: true,
      }),
    ).toEqual({ type: "clear-search" });

    expect(
      resolveGlobalShortcutAction(escape, {
        settingsOpen: false,
        selectedHitOpen: false,
        drawerOpen: false,
        searchActive: false,
        searchInputFocused: true,
      }),
    ).toEqual({ type: "blur-search" });

    expect(resolveGlobalShortcutAction(escape, BASE_STATE)).toEqual({
      type: "none",
    });

    expect(
      resolveGlobalShortcutAction(
        makeKeyEvent({ key: "Escape", isComposing: true }),
        { ...BASE_STATE, settingsOpen: true },
      ),
    ).toEqual({ type: "none" });
  });
});

describe("コンポーネント配線・ARIA キーショートカット表記", () => {
  test("AppNavBar・MapSearchPanel・App がショートカット属性と解除付きリスナーを持つ", () => {
    const navBar = readFileSync(
      resolve(REPO_ROOT, "src/components/AppNavBar.svelte"),
      "utf8",
    );
    const searchPanel = readFileSync(
      resolve(REPO_ROOT, "src/views/MapSearchPanel.svelte"),
      "utf8",
    );
    const appShell = readFileSync(resolve(REPO_ROOT, "src/App.svelte"), "utf8");

    expect(navBar).toContain('aria-keyshortcuts={item.kind === "dialog"');
    expect(navBar).toContain('"Control+, Meta+,"');
    expect(searchPanel).toContain('aria-keyshortcuts="/"');
    expect(searchPanel).toContain("data-place-search-input");
    expect(appShell).toContain(
      'window.addEventListener("keydown", handleWindowKeydown)',
    );
    expect(appShell).toContain(
      'window.removeEventListener("keydown", handleWindowKeydown)',
    );
  });
});
