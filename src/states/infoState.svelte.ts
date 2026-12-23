/** ソフトウェア情報・ガイド・変更履歴・更新確認状態（Tauri 更新確認は IS_TAURI のみ） */

import { openUrl } from "@tauri-apps/plugin-opener";
import type {
  SettingsChangelogRelease,
  SettingsLicenseItem,
} from "@ankred/toolkit-ui/svelte";
import {
  buildReleaseSections,
  buildSettingsChangelogReleases,
} from "../core/changelog.ts";
import type { ReleaseSection } from "../core/changelog.ts";
import { IS_TAURI } from "../core/platform.ts";
import {
  MACHIRUN_DOWNLOAD_SITE_URL,
  MACHIRUN_PASSENGER_PORTAL_URL,
} from "../core/releaseSemver.ts";
import type {
  LicenseAttribution,
  UpdateChannel,
  UpdateCheckSummary,
  UpdateProgressEvent,
} from "../core/types.ts";
import { UpdaterService } from "../core/updater.ts";

const LICENSE_ATTRIBUTIONS: readonly LicenseAttribution[] = [
  {
    name: "Machirun Navigator",
    license: "GPL-3.0-only",
    description:
      "VRChat ワールド「町林市」向けのマップ・路線・経路探索・施設レイヤー閲覧アプリ。",
    url: "https://github.com/Ank-red/machirun-navigator",
  },
  {
    name: "@ankred/toolkit-machirun",
    license: "MPL-2.0 OR GPL-3.0-only",
    description: "共通地図描画・座標変換・経路探索・E2EE テレメトリ基盤。",
    url: "https://github.com/Ank-red/toolkit-machirun",
  },
  {
    name: "@ankred/toolkit-ui",
    license: "MPL-2.0 OR GPL-3.0-only",
    description: "共通 BeerCSS UI コンポーネント・テーマ切替基盤。",
    url: "https://github.com/Ank-red/toolkit-ui",
  },
  {
    name: "toolkit-vr",
    license: "MPL-2.0 OR GPL-3.0-only",
    description: "デスクトップ版向け SteamVR / OpenVR オーバーレイ基盤。",
    url: "https://github.com/Ank-red/toolkit-vr",
  },
  {
    name: "Noto Sans JP",
    license: "SIL Open Font License 1.1",
    description:
      "日本語表示用のバリアブルサンセリフ書体（@fontsource-variable）。",
    url: "https://fontsource.org/fonts/noto-sans-jp",
  },
  {
    name: "Monaspace Neon",
    license: "SIL Open Font License 1.1",
    description:
      "座標・距離・速度・バージョン表記用の等幅書体（@fontsource）。",
    url: "https://fontsource.org/fonts/monaspace-neon",
  },
  {
    name: "Tauri v2 / Svelte 5 / BeerCSS",
    license: "MIT / Apache-2.0",
    description: "デスクトップアプリ基盤およびリアクティブ UI フレームワーク。",
    url: "https://v2.tauri.app/",
  },
];

/** 情報タブの状態管理クラス */
export class InfoState {
  readonly title = __APP_TITLE__;
  readonly version = __APP_VERSION__;
  readonly description = __APP_DESCRIPTION__;
  readonly license =
    typeof __APP_LICENSE__ === "string" ? __APP_LICENSE__ : "GPL-3.0-only";
  readonly authorName = __APP_AUTHOR_NAME__;
  readonly authorUrl = __APP_AUTHOR_URL__;
  readonly repositoryUrl = __APP_REPOSITORY_URL__;
  readonly issuesUrl: string;
  readonly homepageUrl = __APP_HOMEPAGE__;
  readonly portalUrl = MACHIRUN_PASSENGER_PORTAL_URL;
  readonly downloadSiteUrl: string;
  readonly readmeHtml =
    typeof __APP_README_HTML__ === "string" ? __APP_README_HTML__ : "";
  readonly licenseAttributions = LICENSE_ATTRIBUTIONS;
  readonly settingsLicenses: readonly SettingsLicenseItem[];
  readonly sections: ReleaseSection[];
  readonly settingsChangelog: readonly SettingsChangelogRelease[];

  readonly channelOptions: ReadonlyArray<{
    readonly value: UpdateChannel;
    readonly label: string;
  }> = [
    { value: "stable", label: "安定版" },
    { value: "pre-release", label: "プレリリース" },
  ];

  updateChannel = $state<UpdateChannel>(UpdaterService.getChannel());
  isCheckingUpdate = $state(false);
  updateStatusMessage = $state("");
  updateErrorMessage = $state("");

  constructor() {
    this.issuesUrl = `${this.repositoryUrl.replace(/\/+$/, "")}/issues`;
    this.downloadSiteUrl = MACHIRUN_DOWNLOAD_SITE_URL;
    this.sections = buildReleaseSections(__APP_CHANGELOG__ ?? []);
    this.settingsChangelog = buildSettingsChangelogReleases(
      __APP_CHANGELOG__ ?? [],
    );
    this.settingsLicenses = LICENSE_ATTRIBUTIONS.map((item) => ({
      name: item.name,
      license: item.license,
      copyright: item.description,
      url: item.url,
    }));
  }

  formatDownloadBytes(progress: UpdateProgressEvent | null): string {
    if (!progress) return "";
    const dl = UpdaterService.formatBytes(progress.downloadedBytes);
    if (progress.totalBytes && progress.totalBytes > 0) {
      return `${dl} / ${UpdaterService.formatBytes(progress.totalBytes)}`;
    }
    return dl;
  }

  async openExternalUrl(url: string): Promise<void> {
    const trimmed = url.trim();
    if (!trimmed) return;
    if (IS_TAURI) {
      try {
        await openUrl(trimmed);
        return;
      } catch {
        // フォールバック
      }
    }
    window.open(trimmed, "_blank", "noopener,noreferrer");
  }

  async changeChannel(
    nextChannel: UpdateChannel,
    onResult: (summary: UpdateCheckSummary) => void,
    isUpdating: boolean,
  ): Promise<void> {
    if (!IS_TAURI) return;
    this.updateChannel = nextChannel;
    UpdaterService.setChannel(nextChannel);
    onResult({ sameMajor: null, majorUpgrade: null });
    this.updateStatusMessage = "";
    this.updateErrorMessage = "";
    await this.checkUpdate(onResult, isUpdating);
  }

  async checkUpdate(
    onResult: (summary: UpdateCheckSummary) => void,
    isUpdating: boolean,
  ): Promise<void> {
    if (!IS_TAURI || this.isCheckingUpdate || isUpdating) return;
    this.isCheckingUpdate = true;
    this.updateStatusMessage = "";
    this.updateErrorMessage = "";
    try {
      const summary = await UpdaterService.checkAllUpdates(
        this.updateChannel,
        true,
      );
      onResult(summary);
      if (!summary.sameMajor) {
        const notice = UpdaterService.getLastCheckNotice();
        if (notice) {
          this.updateStatusMessage = notice;
        } else if (summary.majorUpgrade) {
          const currentMajor = this.version.split(".")[0] || "1";
          this.updateStatusMessage = `お使いの ${this.title} (v${this.version}) は現在の v${currentMajor} 系で最新です（下に大型アップデートの案内があります）。`;
        } else {
          this.updateStatusMessage = `お使いの ${this.title} (v${this.version}) は最新です。`;
        }
      }
    } catch (err) {
      this.updateErrorMessage =
        err instanceof Error ? err.message : String(err);
    } finally {
      this.isCheckingUpdate = false;
    }
  }
}
