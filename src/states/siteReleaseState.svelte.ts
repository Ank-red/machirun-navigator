/** 独立公式ダウンロード＆使い方ガイドページの状態管理 */

import type { ReadmeTocItem } from "@ankred/toolkit-dev/readme";
import { buildReleaseSections } from "../core/changelog.ts";
import type { ReleaseSection } from "../core/changelog.ts";
import { readStorageString, writeStorageString } from "../core/platform.ts";
import {
  fetchGitHubReleases,
  GITHUB_RELEASES_PAGE_URL,
  MACHIRUN_PASSENGER_PORTAL_URL,
} from "../core/siteReleases.ts";
import type { SiteReleaseEntry } from "../core/siteReleases.ts";
import type { UpdateChannel } from "../core/types.ts";

const SITE_COLOR_MODE_STORAGE_KEY = "machirun_navigator_site_color_mode";

/** 公式サイトのセクションタブ種別 */
export type SiteSection = "download" | "guide" | "spec";

/** 独立公式配布ページの状態管理クラス */
export class SiteReleaseState {
  readonly appTitle = __APP_TITLE__;
  readonly appVersion = __APP_VERSION__;
  readonly appDescription = __APP_DESCRIPTION__;
  readonly appLicense =
    typeof __APP_LICENSE__ === "string" ? __APP_LICENSE__ : "GPL-3.0-only";
  readonly authorName = __APP_AUTHOR_NAME__;
  readonly authorUrl = __APP_AUTHOR_URL__;
  readonly repositoryUrl = __APP_REPOSITORY_URL__;
  readonly issuesUrl: string;
  readonly releasesPageUrl = GITHUB_RELEASES_PAGE_URL;
  readonly passengerPortalUrl = MACHIRUN_PASSENGER_PORTAL_URL;
  readonly readmeHtml: string;
  readonly readmeToc: ReadmeTocItem[];
  readonly changelogSections: ReleaseSection[];

  activeSection = $state<SiteSection>("download");
  selectedChannel = $state<UpdateChannel>("stable");
  colorMode = $state<"dark" | "light">("dark");
  isLoading = $state(true);
  isRateLimited = $state(false);
  errorMessage = $state("");
  stableRelease = $state<SiteReleaseEntry | null>(null);
  prerelease = $state<SiteReleaseEntry | null>(null);

  private hasFetched = false;
  readonly activeRelease: SiteReleaseEntry | null;
  readonly guideTocItems: ReadmeTocItem[];

  constructor() {
    this.issuesUrl = `${this.repositoryUrl.replace(/\/+$/, "")}/issues`;
    this.readmeHtml =
      typeof __APP_README_HTML__ === "string" ? __APP_README_HTML__ : "";
    this.readmeToc = Array.isArray(__APP_README_TOC__)
      ? __APP_README_TOC__
      : [];
    this.changelogSections = buildReleaseSections(__APP_CHANGELOG__ ?? []);
    this.activeRelease = $derived(
      this.selectedChannel === "stable" ? this.stableRelease : this.prerelease,
    );
    this.guideTocItems = $derived(
      this.readmeToc.filter((item) => item.level >= 2 && item.level <= 3),
    );
  }

  mount(): void {
    this.restoreColorMode();
    if (!this.hasFetched) {
      this.hasFetched = true;
      void this.loadReleases();
    }
  }

  async loadReleases(): Promise<void> {
    this.isLoading = true;
    this.errorMessage = "";
    this.isRateLimited = false;

    const result = await fetchGitHubReleases();
    this.isLoading = false;

    if (!result.ok) {
      this.isRateLimited = result.rateLimited;
      this.errorMessage = result.errorMessage;
      return;
    }

    this.stableRelease = result.releases.stable;
    this.prerelease = result.releases.prerelease;
    if (!this.stableRelease && this.prerelease) {
      this.selectedChannel = "pre-release";
    }
  }

  selectSection(section: SiteSection): void {
    this.activeSection = section;
  }

  selectChannel(channel: UpdateChannel): void {
    this.selectedChannel = channel;
  }

  toggleColorMode(): void {
    this.colorMode = this.colorMode === "dark" ? "light" : "dark";
    this.applyColorMode();
    writeStorageString(SITE_COLOR_MODE_STORAGE_KEY, this.colorMode);
  }

  private restoreColorMode(): void {
    const saved = readStorageString(SITE_COLOR_MODE_STORAGE_KEY);
    if (saved === "dark" || saved === "light") {
      this.colorMode = saved;
    }
    this.applyColorMode();
  }

  private applyColorMode(): void {
    if (typeof ui === "function") {
      ui("mode", this.colorMode);
      void ui("theme", "#1565c0");
    }
  }
}
