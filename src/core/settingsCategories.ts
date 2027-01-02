/** 単一 DOM ナビゲーションタブおよび共通設定ダイアログのカテゴリ定義モジュール */

import type {
  ReleaseChangeGroup,
  ReleaseNoteEntry,
  SettingsCategoryItem,
  ToneRole,
} from "aquarim";

/** `__APP_CHANGELOG__`（`releases` 形式）の最小互換入力型 */
export interface RawChangelogRelease {
  readonly version?: string;
  readonly date?: string;
  readonly commits?: ReadonlyArray<
    string | { readonly message?: string; readonly subject?: string }
  >;
}

/** 内部コミット除外済みの変更履歴レコード */
export interface FilteredChangelogRelease {
  readonly version: string;
  readonly date?: string;
  readonly commits: { readonly message: string }[];
}

type PublicChangePrefix = "add" | "change" | "fix" | "remove" | "other";

const BARE_SEMVER_PATTERN = /^v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/i;
const INTERNAL_COMMIT_PATTERN =
  /^(?:dev|chore|ci|test|build)(?:\([^)]*\))?!?\s*[:：]/i;
const PUBLIC_PREFIX_PATTERN = /^\s*(add|change|fix|remove)\s*:\s*/i;

const CHANGE_GROUP_META: Readonly<
  Record<
    PublicChangePrefix,
    {
      readonly id: string;
      readonly label: string;
      readonly icon: string;
      readonly tone: ToneRole;
    }
  >
> = {
  add: {
    id: "add",
    label: "新機能・追加",
    icon: "add_circle",
    tone: "primary",
  },
  change: {
    id: "change",
    label: "変更・改善",
    icon: "sync",
    tone: "secondary",
  },
  fix: {
    id: "fix",
    label: "不具合修正",
    icon: "bug_report",
    tone: "info",
  },
  remove: {
    id: "remove",
    label: "削除・廃止",
    icon: "remove",
    tone: "error",
  },
  other: {
    id: "other",
    label: "その他",
    icon: "info",
    tone: "neutral",
  },
};

const GROUP_ORDER: readonly PublicChangePrefix[] = [
  "add",
  "change",
  "fix",
  "remove",
  "other",
];

/** `__APP_CHANGELOG__`（`releases` 形式）から内部コミットを除いた表示用履歴配列へ整形する */
export function mapChangelogReleases(
  rawReleases: readonly RawChangelogRelease[],
): FilteredChangelogRelease[] {
  const result: FilteredChangelogRelease[] = [];
  for (const rel of rawReleases) {
    const rawVersion = (rel.version ?? "").trim();
    if (!rawVersion) continue;
    const version = /^\d+\.\d+\.\d+/.test(rawVersion)
      ? `v${rawVersion}`
      : rawVersion;
    const commits: { message: string }[] = [];
    for (const item of rel.commits ?? []) {
      const text = (
        typeof item === "string" ? item : (item.message ?? item.subject ?? "")
      ).trim();
      if (
        !text ||
        BARE_SEMVER_PATTERN.test(text) ||
        INTERNAL_COMMIT_PATTERN.test(text) ||
        /^temp$/i.test(text)
      ) {
        continue;
      }
      commits.push({ message: text });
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

/** 変更履歴配列を `AboutPanel` 向けの `ReleaseNoteEntry[]` へ変換する */
export function buildAquarimReleaseNotes(
  rawReleases: readonly RawChangelogRelease[],
): ReleaseNoteEntry[] {
  const filtered = mapChangelogReleases(rawReleases);
  return filtered.map((rel) => {
    const buckets = new Map<PublicChangePrefix, string[]>();
    for (const commit of rel.commits) {
      const firstLine = commit.message.split(/\r?\n/, 1)[0] ?? "";
      const match = PUBLIC_PREFIX_PATTERN.exec(firstLine);
      const key = (match?.[1]?.toLowerCase() ?? "other") as PublicChangePrefix;
      const summary = firstLine.replace(PUBLIC_PREFIX_PATTERN, "").trim();
      if (!summary) continue;
      const list = buckets.get(key);
      if (list) list.push(summary);
      else buckets.set(key, [summary]);
    }

    const groups: ReleaseChangeGroup[] = [];
    for (const key of GROUP_ORDER) {
      const items = buckets.get(key);
      if (!items || items.length === 0) continue;
      const meta = CHANGE_GROUP_META[key];
      groups.push({
        id: meta.id,
        label: meta.label,
        icon: meta.icon,
        tone: meta.tone,
        items,
      });
    }

    return {
      version: rel.version,
      ...(rel.date ? { date: rel.date } : {}),
      groups,
    };
  });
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
  /** ベクターアイコン名 */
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

/**
 * 現在のダイアログ開閉・ドロワー開閉・選択中タブから、`AppNav` でアクティブ表示すべき項目 ID を解決する
 *
 * @param state 現在のナビゲーション状態
 * @returns アクティブ表示対象の `NavigationItemId`
 */
export function resolveActiveNavigationId(state: {
  readonly settingsOpen: boolean;
  readonly drawerOpen: boolean;
  readonly activeTab: WorkspaceTabId;
}): NavigationItemId {
  if (state.settingsOpen) {
    return "settings";
  }
  if (state.drawerOpen) {
    return state.activeTab;
  }
  return "explore";
}
