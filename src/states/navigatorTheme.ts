/** ナビゲーターのテーマ状態・操作ファサード（`navigatorState` 分割モジュール） */
import {
  applyBeerCssThemeColor,
  getThemeModeIcon,
  getThemeModeLabel,
  ThemeController,
} from "@ankred/toolkit-ui/theme";

/** ナビゲーターの既定テーマカラー（BeerCSS 動的パレット生成元） */
export const DEFAULT_THEME_COLOR = "#0078b2";

const themeController = new ThemeController({
  storageKey: "machirun_navigator_theme_mode",
  defaultMode: "system",
  allowSystem: true,
});

/** テーマ設定リアクティブ状態 */
export type NavigatorThemeMode = typeof themeController.mode;
export type NavigatorThemeResolved = typeof themeController.resolved;

/** 現在のテーマ設定・解決済みテーマを読み出す */
export function getCurrentThemeState(): {
  mode: NavigatorThemeMode;
  resolved: NavigatorThemeResolved;
} {
  return { mode: themeController.mode, resolved: themeController.resolved };
}

/** テーマを初期化し、システム配色変更に追従する */
export function initNavigatorThemeController(
  onUpdate: (
    mode: NavigatorThemeMode,
    resolved: NavigatorThemeResolved,
  ) => void,
): void {
  const mode = themeController.restore();
  applyBeerCssThemeColor(DEFAULT_THEME_COLOR);
  onUpdate(mode, themeController.resolved);
  themeController.observeSystemTheme((nextMode, nextResolved) => {
    applyBeerCssThemeColor(DEFAULT_THEME_COLOR);
    onUpdate(nextMode, nextResolved);
  });
}

/** テーマモードを循環切替する */
export function cycleNavigatorThemeController(
  onUpdate: (
    mode: NavigatorThemeMode,
    resolved: NavigatorThemeResolved,
  ) => void,
): void {
  const next = themeController.cycle();
  applyBeerCssThemeColor(DEFAULT_THEME_COLOR);
  onUpdate(next.mode, next.resolved);
}

/** テーマモードを明示指定して切り替える */
export function setNavigatorThemeModeController(
  mode: NavigatorThemeMode,
  onUpdate: (
    mode: NavigatorThemeMode,
    resolved: NavigatorThemeResolved,
  ) => void,
): void {
  themeController.setMode(mode);
  applyBeerCssThemeColor(DEFAULT_THEME_COLOR);
  onUpdate(themeController.mode, themeController.resolved);
}

/** テーマモードに応じたアイコン名 */
export function resolveNavigatorThemeIcon(mode: NavigatorThemeMode): string {
  return getThemeModeIcon(mode);
}

/** テーマモードに応じた日本語ラベル */
export function resolveNavigatorThemeLabel(mode: NavigatorThemeMode): string {
  return getThemeModeLabel(mode);
}
