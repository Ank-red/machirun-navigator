/** 自動アップデータおよびアプリ共通の GitHub Releases URL 検証・SemVer 解析 */

/** Machirun 乗客向けポータル URL */
export const MACHIRUN_PASSENGER_PORTAL_URL = "https://machirun.ank.red";

/** Machirun Navigator デスクトップ版配布ページ URL */
export const MACHIRUN_DOWNLOAD_SITE_URL =
  "https://machirun.ank.red/download/navigator/";

/** ダウンロードリンクとして許可するホスト名一覧（小文字） */
export const ALLOWED_RELEASE_DOWNLOAD_HOSTS: ReadonlySet<string> = new Set([
  "github.com",
  "objects.githubusercontent.com",
  "release-assets.githubusercontent.com",
]);

/** パース済み SemVer 構造体 */
export interface ParsedSemver {
  /** メジャーバージョン番号（0 以上の整数） */
  readonly major: number;
  /** マイナーバージョン番号（0 以上の整数） */
  readonly minor: number;
  /** パッチバージョン番号（0 以上の整数） */
  readonly patch: number;
  /** プレリリース識別子配列（安定版は空配列） */
  readonly prerelease: string[];
}

/**
 * ダウンロード URL が `https:` かつ許可ホストのみを指すことを検証する
 */
export function validateReleaseDownloadUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:") return null;
  if (parsed.username || parsed.password || parsed.port) return null;
  if (!ALLOWED_RELEASE_DOWNLOAD_HOSTS.has(parsed.hostname.toLowerCase())) {
    return null;
  }
  return parsed.toString();
}

/**
 * SemVer 2.0 形式タグ文字列をパースする
 */
export function parseSemverTag(tag: string): ParsedSemver | null {
  const cleaned = tag.trim().replace(/^v/i, "").split("+")[0] ?? "";
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(cleaned);
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ? match[4].split(".") : [],
  };
}

/**
 * 2 つのリリースタグを SemVer 優先・公開日時フォールバックで比較する
 */
export function compareReleaseSemver(
  tagA: string,
  tagB: string,
  publishedAtA?: string,
  publishedAtB?: string,
): number {
  const semA = parseSemverTag(tagA);
  const semB = parseSemverTag(tagB);

  if (semA && semB) {
    if (semA.major !== semB.major) return semA.major - semB.major;
    if (semA.minor !== semB.minor) return semA.minor - semB.minor;
    if (semA.patch !== semB.patch) return semA.patch - semB.patch;

    const aHasPre = semA.prerelease.length > 0;
    const bHasPre = semB.prerelease.length > 0;
    if (!aHasPre && bHasPre) return 1;
    if (aHasPre && !bHasPre) return -1;

    const len = Math.max(semA.prerelease.length, semB.prerelease.length);
    for (let i = 0; i < len; i += 1) {
      const idA = semA.prerelease[i];
      const idB = semB.prerelease[i];
      if (idA === undefined) return -1;
      if (idB === undefined) return 1;
      if (idA === idB) continue;

      const aIsNum = /^\d+$/.test(idA);
      const bIsNum = /^\d+$/.test(idB);
      if (aIsNum && bIsNum) return Number(idA) - Number(idB);
      if (aIsNum !== bIsNum) return aIsNum ? -1 : 1;
      return idA < idB ? -1 : 1;
    }
  }

  const timeA = publishedAtA ? Date.parse(publishedAtA) : Number.NaN;
  const timeB = publishedAtB ? Date.parse(publishedAtB) : Number.NaN;
  if (Number.isFinite(timeA) && Number.isFinite(timeB) && timeA !== timeB) {
    return timeA - timeB;
  }

  if (semA && !semB) return 1;
  if (!semA && semB) return -1;
  return 0;
}
