/** 公式配布ページ・自動アップデータ共通の GitHub Releases 検証・SemVer 解析 */

/** GitHub Releases 一覧 API エンドポイント */
export const GITHUB_RELEASES_API_URL =
  "https://api.github.com/repos/Ank-red/machirun-navigator/releases?per_page=20";

/** GitHub Releases ページ URL（フォールバック先） */
export const GITHUB_RELEASES_PAGE_URL =
  "https://github.com/Ank-red/machirun-navigator/releases";

/** Machirun 乗客向けポータル URL */
export const MACHIRUN_PASSENGER_PORTAL_URL = "https://machirun.ank.red";

/** ダウンロードリンクとして許可するホスト名一覧（小文字） */
export const ALLOWED_RELEASE_DOWNLOAD_HOSTS: ReadonlySet<string> = new Set([
  "github.com",
  "objects.githubusercontent.com",
  "release-assets.githubusercontent.com",
]);

/** GitHub Releases API リクエストタイムアウト（ミリ秒） */
export const RELEASE_FETCH_TIMEOUT_MS = 8000;

/** 配布インストーラのプラットフォーム種別 */
export type InstallerPlatform =
  "windows-nsis" | "linux-appimage" | "linux-deb" | "linux-rpm";

/** 検証済みインストーラアセット情報 */
export interface SiteReleaseAsset {
  readonly platform: InstallerPlatform;
  readonly platformLabel: string;
  readonly hint: string;
  readonly icon: string;
  readonly name: string;
  readonly downloadUrl: string;
  readonly sizeBytes: number;
}

/** 検証・整形済みリリース情報 */
export interface SiteReleaseEntry {
  readonly tagName: string;
  readonly name: string;
  readonly prerelease: boolean;
  readonly publishedAt: string;
  readonly htmlUrl: string;
  readonly body: string;
  readonly installers: SiteReleaseAsset[];
}

/** GitHub Releases API 解析結果 */
export interface ParsedSiteReleases {
  readonly stable: SiteReleaseEntry | null;
  readonly prerelease: SiteReleaseEntry | null;
}

/** リリース取得結果 */
export interface SiteReleaseFetchResult {
  readonly ok: boolean;
  readonly rateLimited: boolean;
  readonly releases: ParsedSiteReleases;
  readonly errorMessage: string;
}

/** パース済み SemVer 構造体 */
export interface ParsedSemver {
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
  readonly prerelease: string[];
}

interface RawGitHubAsset {
  name?: unknown;
  browser_download_url?: unknown;
  size?: unknown;
}

interface RawGitHubRelease {
  tag_name?: unknown;
  name?: unknown;
  draft?: unknown;
  prerelease?: unknown;
  published_at?: unknown;
  html_url?: unknown;
  body?: unknown;
  assets?: unknown;
}

const PLATFORM_META: Record<
  InstallerPlatform,
  { order: number; label: string; hint: string; icon: string }
> = {
  "windows-nsis": {
    order: 0,
    label: "Windows インストーラ",
    hint: "Windows 10 / 11 (x64, .exe)",
    icon: "desktop_windows",
  },
  "linux-appimage": {
    order: 1,
    label: "Linux AppImage",
    hint: "汎用ポータブル形式 (.AppImage)",
    icon: "terminal",
  },
  "linux-deb": {
    order: 2,
    label: "Linux Debian / Ubuntu",
    hint: "Debian / Ubuntu 系パッケージ (.deb)",
    icon: "deployed_code",
  },
  "linux-rpm": {
    order: 3,
    label: "Linux Fedora / RHEL",
    hint: "Fedora / openSUSE / RHEL 系 (.rpm)",
    icon: "deployed_code",
  },
};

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
 * アセットファイル名から配布インストーラ種別を判定する
 */
export function classifyInstallerAsset(
  fileName: string,
): InstallerPlatform | null {
  const lower = fileName.trim().toLowerCase();
  if (!lower || lower.endsWith(".sig") || lower.endsWith(".json")) {
    return null;
  }
  if (lower.endsWith("_x64-setup.exe") || lower.endsWith("-setup.exe")) {
    return "windows-nsis";
  }
  if (lower.endsWith(".appimage")) return "linux-appimage";
  if (lower.endsWith(".deb")) return "linux-deb";
  if (lower.endsWith(".rpm")) return "linux-rpm";
  return null;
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

/**
 * GitHub Releases API JSON から最新の安定版・プレリリース情報を抽出する
 */
export function parseGitHubReleases(raw: unknown): ParsedSiteReleases {
  if (!Array.isArray(raw)) {
    return { stable: null, prerelease: null };
  }

  let stable: SiteReleaseEntry | null = null;
  let prerelease: SiteReleaseEntry | null = null;

  for (const item of raw) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const rel = item as RawGitHubRelease;
    if (rel.draft === true) continue;

    const tagName = typeof rel.tag_name === "string" ? rel.tag_name.trim() : "";
    if (!tagName) continue;

    const isPrerelease = Boolean(rel.prerelease);
    const publishedAt =
      typeof rel.published_at === "string" ? rel.published_at.trim() : "";
    const currentBest = isPrerelease ? prerelease : stable;
    if (
      currentBest &&
      compareReleaseSemver(
        tagName,
        currentBest.tagName,
        publishedAt,
        currentBest.publishedAt,
      ) <= 0
    ) {
      continue;
    }

    const rawAssets = Array.isArray(rel.assets) ? rel.assets : [];
    const seenPlatforms = new Set<InstallerPlatform>();
    const installers: SiteReleaseAsset[] = [];

    for (const rawAsset of rawAssets) {
      if (
        !rawAsset ||
        typeof rawAsset !== "object" ||
        Array.isArray(rawAsset)
      ) {
        continue;
      }
      const asset = rawAsset as RawGitHubAsset;
      const name = typeof asset.name === "string" ? asset.name.trim() : "";
      const rawUrl =
        typeof asset.browser_download_url === "string"
          ? asset.browser_download_url
          : "";
      const platform = classifyInstallerAsset(name);
      if (!platform || seenPlatforms.has(platform)) continue;
      const safeUrl = validateReleaseDownloadUrl(rawUrl);
      if (!safeUrl) continue;

      seenPlatforms.add(platform);
      const meta = PLATFORM_META[platform];
      installers.push({
        platform,
        platformLabel: meta.label,
        hint: meta.hint,
        icon: meta.icon,
        name,
        downloadUrl: safeUrl,
        sizeBytes:
          typeof asset.size === "number" &&
          Number.isFinite(asset.size) &&
          asset.size > 0
            ? asset.size
            : 0,
      });
    }

    installers.sort(
      (a, b) =>
        PLATFORM_META[a.platform].order - PLATFORM_META[b.platform].order,
    );

    const safeHtmlUrl =
      typeof rel.html_url === "string"
        ? (validateReleaseDownloadUrl(rel.html_url) ?? GITHUB_RELEASES_PAGE_URL)
        : GITHUB_RELEASES_PAGE_URL;

    const entry: SiteReleaseEntry = {
      tagName,
      name:
        typeof rel.name === "string" && rel.name.trim().length > 0
          ? rel.name.trim()
          : tagName,
      prerelease: isPrerelease,
      publishedAt,
      htmlUrl: safeHtmlUrl,
      body: typeof rel.body === "string" ? rel.body.trim() : "",
      installers,
    };

    if (isPrerelease) {
      prerelease = entry;
    } else {
      stable = entry;
    }
  }

  return { stable, prerelease };
}

/** バイトサイズを読みやすい単位へ整形する */
export function formatAssetSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** ISO 8601 日時文字列を YYYY-MM-DD へ整形する */
export function formatReleaseDate(iso: string): string {
  if (!iso) return "";
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(iso);
  return match?.[1] ?? iso;
}

/**
 * GitHub Releases API から最新リリース情報を単発取得する
 */
export async function fetchGitHubReleases(
  fetchImpl: typeof fetch = fetch,
): Promise<SiteReleaseFetchResult> {
  try {
    const res = await fetchImpl(GITHUB_RELEASES_API_URL, {
      headers: { Accept: "application/vnd.github+json" },
      signal: AbortSignal.timeout(RELEASE_FETCH_TIMEOUT_MS),
    });

    if (res.status === 403) {
      return {
        ok: false,
        rateLimited: true,
        releases: { stable: null, prerelease: null },
        errorMessage:
          "GitHub API のアクセス上限（レート制限）に達したため、最新インストーラ一覧を取得できませんでした。下のリンクから GitHub Releases ページを直接開いてください。",
      };
    }

    if (!res.ok) {
      return {
        ok: false,
        rateLimited: false,
        releases: { stable: null, prerelease: null },
        errorMessage: `GitHub Releases の取得に失敗しました (HTTP ${res.status})。GitHub Releases ページから直接ダウンロードしてください。`,
      };
    }

    const json: unknown = await res.json();
    return {
      ok: true,
      rateLimited: false,
      releases: parseGitHubReleases(json),
      errorMessage: "",
    };
  } catch {
    return {
      ok: false,
      rateLimited: false,
      releases: { stable: null, prerelease: null },
      errorMessage:
        "ネットワーク未接続またはタイムアウトによりリリース情報を取得できませんでした。通信環境をご確認いただくか、GitHub Releases ページを直接開いてください。",
    };
  }
}
