/** コミット履歴のバージョン・カテゴリ別整形ヘルパー */

import type { SettingsChangelogRelease } from "@ankred/toolkit-ui/svelte";
import type { CommitEntry } from "./types.ts";

/** 整形後のコミット表示アイテム */
export interface CommitItem {
  readonly hash: string;
  readonly date: string;
  readonly message: string;
}

/** カテゴリごとに分類されたコミットグループ */
export interface CategoryGroup {
  readonly key: string;
  readonly label: string;
  readonly icon: string;
  readonly commits: CommitItem[];
}

/** リリースバージョン単位のセクション */
export interface ReleaseSection {
  readonly version: string;
  readonly date: string;
  readonly categories: CategoryGroup[];
}

interface CategoryRule {
  readonly key: string;
  readonly label: string;
  readonly icon: string;
  readonly prefixes: readonly string[];
}

/** コミットプレフィックスと表示カテゴリの共通ルール一覧 */
export const CATEGORY_RULES: readonly CategoryRule[] = [
  {
    key: "add",
    label: "追加",
    icon: "add_circle",
    prefixes: ["add", "feat", "feature", "new"],
  },
  {
    key: "change",
    label: "変更・改善",
    icon: "build",
    prefixes: ["change", "update", "improve", "refactor", "perf", "style"],
  },
  {
    key: "fix",
    label: "修正",
    icon: "bug_report",
    prefixes: ["fix", "bugfix", "hotfix"],
  },
  {
    key: "remove",
    label: "削除",
    icon: "delete",
    prefixes: ["remove", "del", "delete", "clean"],
  },
  {
    key: "other",
    label: "その他",
    icon: "commit",
    prefixes: [],
  },
];

/**
 * コミット 1 行メッセージからカテゴリキーと本文を抽出する
 */
export function parseCommitSubject(subject: string): {
  categoryKey: string;
  cleanMessage: string;
} {
  const match = subject.match(/^([a-zA-Z]+)(?:\([^)]+\))?\s*[:：]\s*(.+)$/);
  if (match && match[1] && match[2]) {
    const prefix = match[1].toLowerCase();
    const body = match[2].trim();
    const found = CATEGORY_RULES.find((rule) => rule.prefixes.includes(prefix));
    if (found) {
      return { categoryKey: found.key, cleanMessage: body };
    }
  }
  return { categoryKey: "other", cleanMessage: subject.trim() };
}

/**
 * コミット配列をカテゴリルール順にグルーピングする
 */
export function groupCommitsByCategory(
  commits: readonly CommitEntry[],
): CategoryGroup[] {
  const map = new Map<string, CommitItem[]>();

  for (const commit of commits) {
    const { categoryKey, cleanMessage } = parseCommitSubject(commit.subject);
    const list = map.get(categoryKey) ?? [];
    list.push({
      hash: commit.hash,
      date: commit.date,
      message: cleanMessage,
    });
    map.set(categoryKey, list);
  }

  return CATEGORY_RULES.filter((rule) => map.has(rule.key)).map((rule) => ({
    key: rule.key,
    label: rule.label,
    icon: rule.icon,
    commits: map.get(rule.key)!,
  }));
}

/**
 * ビルド時注入のフラット変更履歴をバージョン・カテゴリ単位のセクション配列へ整形する
 */
export function buildReleaseSections(
  rawCommits: readonly CommitEntry[],
): ReleaseSection[] {
  const rawSections: {
    version: string;
    date: string;
    commits: CommitEntry[];
  }[] = [];

  let current = {
    version: "最新 / 未リリース",
    date: rawCommits[0]?.date ?? "",
    commits: [] as CommitEntry[],
  };

  const seenHashes = new Set<string>();
  for (const commit of rawCommits) {
    const hash = commit.hash.trim();
    if (hash && seenHashes.has(hash)) {
      continue;
    }
    if (hash) {
      seenHashes.add(hash);
    }
    const trimmed = commit.subject.trim();
    const isVersionOnly =
      /^v?[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?$/i.test(trimmed);
    const isInternalCommit =
      /^(?:dev|chore|ci|test|build)(?:\([^)]*\))?!?\s*[:：]/i.test(trimmed) ||
      /^temp$/i.test(trimmed);

    if (commit.versionTag) {
      if (current.commits.length > 0) {
        rawSections.push(current);
      }
      current = {
        version: `v${commit.versionTag}`,
        date: commit.date,
        commits: [],
      };
      if (!isVersionOnly && !isInternalCommit) {
        current.commits.push(commit);
      }
    } else if (!isVersionOnly && !isInternalCommit) {
      current.commits.push(commit);
    }
  }

  if (current.commits.length > 0) {
    rawSections.push(current);
  }

  return rawSections.map((section) => ({
    version: section.version,
    date: section.date,
    categories: groupCommitsByCategory(section.commits),
  }));
}

/**
 * ビルド時注入のフラット変更履歴を `SettingsAboutPanel` 互換のバージョン配列へ変換する
 *
 * @param rawCommits ビルド時注入のコミット履歴
 * @returns バージョン単位の変更履歴配列
 */
export function buildSettingsChangelogReleases(
  rawCommits: readonly CommitEntry[],
): SettingsChangelogRelease[] {
  const sections: Array<{
    version: string;
    date: string;
    commits: Array<{ readonly message: string }>;
  }> = [];

  let current = {
    version: "最新 / 未リリース",
    date: rawCommits[0]?.date ?? "",
    commits: [] as Array<{ readonly message: string }>,
  };

  const seenHashes = new Set<string>();
  for (const commit of rawCommits) {
    const hash = commit.hash.trim();
    if (hash && seenHashes.has(hash)) {
      continue;
    }
    if (hash) {
      seenHashes.add(hash);
    }
    const trimmed = commit.subject.trim();
    const isVersionOnly =
      /^v?[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?$/i.test(trimmed);
    const isInternalCommit =
      /^(?:dev|chore|ci|test|build)(?:\([^)]*\))?!?\s*[:：]/i.test(trimmed) ||
      /^temp$/i.test(trimmed);

    if (commit.versionTag) {
      if (current.commits.length > 0) {
        sections.push(current);
      }
      current = {
        version: commit.versionTag,
        date: commit.date,
        commits: [],
      };
      if (!isVersionOnly && !isInternalCommit) {
        current.commits.push({ message: trimmed });
      }
    } else if (!isVersionOnly && !isInternalCommit) {
      current.commits.push({ message: trimmed });
    }
  }

  if (current.commits.length > 0) {
    sections.push(current);
  }

  return sections;
}
