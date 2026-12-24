/** 単一 DOM ナビゲーションタブおよび共通設定ダイアログのカテゴリ定義モジュール */

import type {
  SettingsCategoryItem,
  SettingsChangelogRelease,
} from "@ankred/toolkit-ui/svelte";

/** `__APP_CHANGELOG__` 生リリース入力の最小互換型 */
export interface RawChangelogRelease {
  readonly version?: string;
  readonly date?: string;
  readonly commits?: ReadonlyArray<
    string | { readonly message?: string; readonly subject?: string }
  >;
}

/** `__APP_CHANGELOG__`（`releases` 形式）から `Dev:` を除いた表示用履歴配列へ整形する */
export function mapChangelogReleases(
  rawReleases: readonly RawChangelogRelease[],
): SettingsChangelogRelease[] {
  const result: SettingsChangelogRelease[] = [];
  for (const rel of rawReleases) {
    const version = (rel.version ?? "").trim();
    if (!version) continue;
    const commits: { message: string }[] = [];
    for (const item of rel.commits ?? []) {
      const message = (
        typeof item === "string" ? item : (item.message ?? item.subject ?? "")
      ).trim();
      if (!message || /^Dev\s*:/i.test(message)) continue;
      commits.push({ message });
    }
    if (commits.length === 0) continue;
    result.push({
      version,
      ...(rel.date ? { date: rel.date } : {}),
      commits,
    });
  }
  return result;
}

/** マップ画面の機能切替タブ識別子 */
export type WorkspaceTabId = "explore" | "route" | "layers" | "desktop";

/** 単一 DOM タブバーに並ぶ項目の識別子（ダイアログ起動ボタン含む） */
export type NavigationItemId = WorkspaceTabId | "settings";

/** ナビゲーションタブ項目の宣言的定義 */
export interface NavigationItemSpec {
  /** 項目一意 ID */
  readonly id: NavigationItemId;
  /** 利用者向け短縮ラベル */
  readonly label: string;
  /** Material Symbols アイコン名 */
  readonly icon: string;
  /** 操作種別（パネル切替または設定ダイアログ起動） */
  readonly kind: "tab" | "dialog";
  /** デスクトップ（Tauri）環境限定か */
  readonly desktopOnly: boolean;
}

/** 設定ダイアログのカテゴリ識別子 */
export type SettingsCategoryId = "map" | "vr" | "integration" | "about";

/** 全ナビゲーション項目の宣言的定義配列（表示順） */
const NAVIGATION_ITEM_SPECS: readonly NavigationItemSpec[] = [
  {
    id: "explore",
    label: "探索",
    icon: "explore",
    kind: "tab",
    desktopOnly: false,
  },
  {
    id: "route",
    label: "経路",
    icon: "route",
    kind: "tab",
    desktopOnly: false,
  },
  {
    id: "layers",
    label: "レイヤー",
    icon: "layers",
    kind: "tab",
    desktopOnly: false,
  },
  {
    id: "desktop",
    label: "連携",
    icon: "settings_input_antenna",
    kind: "tab",
    desktopOnly: true,
  },
  {
    id: "settings",
    label: "設定",
    icon: "settings",
    kind: "dialog",
    desktopOnly: false,
  },
];

/** 設定ダイアログの全カテゴリ定義（デスクトップ専用項目を含む） */
const SETTINGS_CATEGORY_SPECS: ReadonlyArray<
  SettingsCategoryItem & {
    readonly id: SettingsCategoryId;
    readonly desktopOnly: boolean;
  }
> = [
  {
    id: "map",
    label: "地図・背景",
    icon: "map",
    description: "背景地図・表示レイヤー・テーマ配色",
    desktopOnly: false,
  },
  {
    id: "vr",
    label: "VR オーバーレイ",
    icon: "vrpano",
    description: "SteamVR オーバーレイの配置とプレビュー",
    desktopOnly: true,
  },
  {
    id: "integration",
    label: "OSC・移動ログ協力",
    icon: "sensors",
    description: "VRChat 現在地連携と匿名移動ログ送信",
    desktopOnly: true,
  },
  {
    id: "about",
    label: "ソフトウェア情報",
    icon: "info",
    description: "バージョン・アップデート・ライセンス・変更履歴",
    desktopOnly: false,
  },
];

/**
 * 実行環境に応じた単一 DOM ナビゲーション項目一覧を返す
 *
 * Web 版ではデスクトップ専用項目（連携）を完全に除外する。
 *
 * @param isDesktop デスクトップ（Tauri）環境なら `true`
 * @returns 表示対象のナビゲーション項目一覧
 */
export function buildNavigationItems(
  isDesktop: boolean,
): readonly NavigationItemSpec[] {
  return NAVIGATION_ITEM_SPECS.filter((item) => isDesktop || !item.desktopOnly);
}

/**
 * 実行環境に応じた共通設定ダイアログのカテゴリ一覧を返す
 *
 * Web 版ではデスクトップ専用カテゴリ（VR オーバーレイ・OSC/移動ログ協力）を除外する。
 *
 * @param isDesktop デスクトップ（Tauri）環境なら `true`
 * @returns 設定ダイアログへ渡すカテゴリ配列
 */
export function buildSettingsCategories(
  isDesktop: boolean,
): readonly SettingsCategoryItem[] {
  return SETTINGS_CATEGORY_SPECS.filter(
    (category) => isDesktop || !category.desktopOnly,
  ).map(({ id, label, icon, description }) => ({
    id,
    label,
    icon,
    ...(description ? { description } : {}),
  }));
}

/**
 * 指定タブ ID が現在の実行環境で有効か検証し、無効時は `"explore"` へ丸める
 *
 * @param tabId 検証対象タブ ID
 * @param isDesktop デスクトップ（Tauri）環境なら `true`
 * @returns 安全なタブ ID
 */
export function sanitizeWorkspaceTab(
  tabId: WorkspaceTabId,
  isDesktop: boolean,
): WorkspaceTabId {
  if (tabId === "desktop" && !isDesktop) {
    return "explore";
  }
  return tabId;
}
