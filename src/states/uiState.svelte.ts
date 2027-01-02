/** ナビゲーターの UI・テーマ・ダイアログ・ナビゲーション状態管理（Svelte 5 Runes クラス） */

import {
  applySeedThemeToDocument,
  getThemeModeIcon,
  getThemeModeLabel,
  ThemeController,
} from "aquarim";
import type { ResolvedColorMode, ThemeMode } from "aquarim";
import { ToastState } from "aquarim/svelte";
import { IS_TAURI } from "../core/platform.ts";
import type {
  NavigationItemId,
  SettingsCategoryId,
  WorkspaceTabId,
} from "../core/settingsCategories.ts";
import {
  resolveActiveNavigationId,
  sanitizeWorkspaceTab,
} from "../core/settingsCategories.ts";

/** ナビゲーターの既定テーマカラー（Material 3 HCT シード） */
const NAVIGATOR_THEME_COLOR = "#0078b2";

const themeController = new ThemeController({
  storageKey: "machirun_navigator_theme_mode",
  defaultMode: "system",
  allowSystem: true,
  defaultSeedColor: NAVIGATOR_THEME_COLOR,
});

/** ナビゲーターのテーマ選択モード（`light` / `dark` / `system`） */
export type NavigatorThemeMode = ThemeMode;
/** システム設定解決後の実適用テーマ（`light` / `dark`） */
export type NavigatorThemeResolved = ResolvedColorMode;

function syncDocumentThemeAttribute(resolved: ResolvedColorMode): void {
  if (typeof document !== "undefined" && document.documentElement) {
    document.documentElement.dataset["theme"] = resolved;
  }
}

/** UI レイアウト・設定ダイアログ・テーマのリアクティブ状態クラス */
class UiState {
  activeTab = $state<WorkspaceTabId>("explore");
  drawerOpen = $state(false);
  settingsOpen = $state(false);
  settingsCategoryId = $state<SettingsCategoryId>("map");
  themeMode = $state<NavigatorThemeMode>(themeController.mode);
  themeResolved = $state<NavigatorThemeResolved>(themeController.resolved);
  readonly toasts = new ToastState({ maxVisible: 4 });

  /** `AppNav` で現在ハイライトすべき項目 ID */
  readonly activeNavId = $derived<NavigationItemId>(
    resolveActiveNavigationId({
      settingsOpen: this.settingsOpen,
      drawerOpen: this.drawerOpen,
      activeTab: this.activeTab,
    }),
  );

  readonly themeIcon = $derived(getThemeModeIcon(this.themeMode));
  readonly themeLabel = $derived(getThemeModeLabel(this.themeMode));

  /** テーマを復元し、システム配色変更へ追従する */
  initTheme(): void {
    const mode = themeController.restore();
    applySeedThemeToDocument(NAVIGATOR_THEME_COLOR);
    this.themeMode = mode;
    this.themeResolved = themeController.resolved;
    syncDocumentThemeAttribute(this.themeResolved);
    themeController.observeSystemTheme((nextMode, nextResolved) => {
      this.themeMode = nextMode;
      this.themeResolved = nextResolved;
      syncDocumentThemeAttribute(nextResolved);
    });
  }

  /** テーマモードを循環切替する */
  cycleTheme(): void {
    const next = themeController.cycle();
    this.themeMode = next.mode;
    this.themeResolved = next.resolved;
    syncDocumentThemeAttribute(next.resolved);
  }

  /** テーマモードを明示指定して切り替える */
  setThemeMode(mode: NavigatorThemeMode): void {
    const resolved = themeController.setMode(mode);
    this.themeMode = themeController.mode;
    this.themeResolved = resolved;
    syncDocumentThemeAttribute(resolved);
  }

  /** 補助ドロワーを閉じて通常の地図探索タブ状態へ戻す */
  closeDrawer(): void {
    this.drawerOpen = false;
    this.activeTab = "explore";
  }

  /** ナビゲーションタブを選択する（同一タブ再押下で補助パネルを折りたたむ） */
  selectWorkspaceTab(tabId: WorkspaceTabId): void {
    const safeTab = sanitizeWorkspaceTab(tabId, IS_TAURI);
    if (safeTab === "explore") {
      this.closeDrawer();
      return;
    }
    if (this.activeTab === safeTab && this.drawerOpen) {
      this.closeDrawer();
      return;
    }
    this.activeTab = safeTab;
    this.drawerOpen = true;
  }

  /** `AppNav` の項目選択（タブ切替・同一タブ再押下での折りたたみ・設定ダイアログ起動）を処理する */
  selectNavigationItem(itemId: string): boolean {
    if (itemId === "settings") {
      this.openSettingsDialog("map");
      return false;
    }
    if (
      itemId === "explore" ||
      itemId === "route" ||
      itemId === "layers" ||
      itemId === "desktop"
    ) {
      this.selectWorkspaceTab(itemId);
      return this.drawerOpen;
    }
    return false;
  }

  /** トースト通知を画面右下（Top Layer）へ送出する */
  notify(
    message: string,
    tone:
      | "primary"
      | "secondary"
      | "info"
      | "success"
      | "warning"
      | "error" = "info",
    title?: string,
  ): void {
    const trimmed = message.trim();
    if (!trimmed) return;
    this.toasts.push({
      ...(title ? { title } : {}),
      message: trimmed,
      tone,
    });
  }

  /** 共通設定ダイアログを開く */
  openSettingsDialog(categoryId: SettingsCategoryId = "map"): void {
    const safeCategory: SettingsCategoryId =
      !IS_TAURI && (categoryId === "vr" || categoryId === "integration")
        ? "map"
        : categoryId;
    this.settingsCategoryId = safeCategory;
    this.settingsOpen = true;
  }

  /** 共通設定ダイアログを閉じる */
  closeSettingsDialog(): void {
    this.settingsOpen = false;
  }
}

/** アプリ全体で共有する UI 状態シングルトン */
export const uiState = new UiState();
