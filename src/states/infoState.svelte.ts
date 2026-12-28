/** ソフトウェア情報・ガイド・変更履歴・更新確認状態（Tauri 更新確認は動的分離） */

import { sanitizeExternalUrl } from "@ankred/toolkit-ui";
import type {
  SettingsChangelogRelease,
  SettingsLicenseItem,
} from "@ankred/toolkit-ui/svelte";
import { formatByteSize } from "@ankred/toolkit-ui/updater";
import {
  MACHIRUN_DOWNLOAD_SITE_URL,
  MACHIRUN_PASSENGER_PORTAL_URL,
} from "../core/cloudConfig.ts";
import { IS_TAURI } from "../core/platform.ts";
import { mapChangelogReleases } from "../core/settingsCategories.ts";
import type { RawChangelogRelease } from "../core/settingsCategories.ts";
import type {
  LicenseAttribution,
  UpdateChannel,
  UpdateCheckSummary,
  UpdateProgressEvent,
} from "../core/types.ts";
import {
  checkAllUpdates,
  getLastUpdateCheckNotice,
  getUpdateChannel,
  setUpdateChannel,
} from "../core/updater.ts";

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
    license: "MPL-2.0",
    description: "共通地図描画・座標変換・経路探索・E2EE テレメトリ基盤。",
    url: "https://github.com/Ank-red/toolkit-machirun",
  },
  {
    name: "@ankred/toolkit-ui",
    license: "MPL-2.0",
    description: "共通 BeerCSS UI コンポーネント・テーマ切替基盤。",
    url: "https://github.com/Ank-red/toolkit-ui",
  },
  {
    name: "toolkit-vr",
    license: "MPL-2.0",
    description: "デスクトップ版向け SteamVR / OpenVR オーバーレイ・OSC 基盤。",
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
  readonly settingsChangelog: readonly SettingsChangelogRelease[];

  readonly channelOptions: ReadonlyArray<{
    readonly value: UpdateChannel;
    readonly label: string;
  }> = [
    { value: "stable", label: "安定版" },
    { value: "pre-release", label: "プレリリース" },
  ];

  updateChannel = $state<UpdateChannel>(getUpdateChannel());
  isCheckingUpdate = $state(false);
  updateStatusMessage = $state("");
  updateErrorMessage = $state("");
  #checkSeq = 0;
  private readonly byteFormatter = formatByteSize;
  private readonly urlSanitizer = sanitizeExternalUrl;

  constructor() {
    this.issuesUrl = `${this.repositoryUrl.replace(/\/+$/, "")}/issues`;
    this.downloadSiteUrl = MACHIRUN_DOWNLOAD_SITE_URL;
    const rawChangelog = Array.isArray(__APP_CHANGELOG__)
      ? (__APP_CHANGELOG__ as readonly RawChangelogRelease[])
      : [];
    this.settingsChangelog = mapChangelogReleases(rawChangelog);
    this.settingsLicenses = LICENSE_ATTRIBUTIONS.map((item) => ({
      name: item.name,
      license: item.license,
      copyright: item.description,
      url: item.url,
    }));
  }

  formatDownloadBytes(progress: UpdateProgressEvent | null): string {
    if (!progress) return "";
    const dl = this.byteFormatter(progress.downloadedBytes);
    if (progress.totalBytes && progress.totalBytes > 0) {
      return `${dl} / ${this.byteFormatter(progress.totalBytes)}`;
    }
    return dl;
  }

  async openExternalUrl(url: string): Promise<void> {
    const safeUrl = this.urlSanitizer(url);
    if (!safeUrl) return;
    if (
      !(typeof __IS_TAURI_BUILD__ === "boolean" && !__IS_TAURI_BUILD__) &&
      IS_TAURI
    ) {
      try {
        const { openUrl } = await import("@tauri-apps/plugin-opener");
        await openUrl(safeUrl);
        return;
      } catch {
        // ブラウザフォールバック
      }
    }
    window.open(safeUrl, "_blank", "noopener,noreferrer");
  }

  async changeChannel(
    nextChannel: UpdateChannel,
    onResult: (summary: UpdateCheckSummary) => void,
    isUpdating: boolean,
  ): Promise<void> {
    if (!IS_TAURI || isUpdating) return;
    this.updateChannel = nextChannel;
    setUpdateChannel(nextChannel);
    onResult({ sameMajor: null, majorUpgrade: null });
    this.updateStatusMessage = "";
    this.updateErrorMessage = "";
    await this.checkUpdate(onResult, isUpdating);
  }

  async checkUpdate(
    onResult: (summary: UpdateCheckSummary) => void,
    isUpdating: boolean,
  ): Promise<void> {
    if (!IS_TAURI || isUpdating) return;
    const seq = ++this.#checkSeq;
    this.isCheckingUpdate = true;
    this.updateStatusMessage = "";
    this.updateErrorMessage = "";
    try {
      const outcome = await checkAllUpdates(this.updateChannel, true);
      if (seq !== this.#checkSeq || outcome.stale) return;
      onResult(outcome.summary);
      if (!outcome.summary.sameMajor) {
        const notice = outcome.notice || getLastUpdateCheckNotice();
        if (notice) {
          this.updateStatusMessage = notice;
        } else if (outcome.summary.majorUpgrade) {
          const currentMajor = this.version.split(".")[0] || "1";
          this.updateStatusMessage = `お使いの ${this.title} (v${this.version}) は現在の v${currentMajor} 系で最新です（下に大型アップデートの案内があります）。`;
        } else {
          this.updateStatusMessage = `お使いの ${this.title} (v${this.version}) は最新です。`;
        }
      }
    } catch (err) {
      if (seq !== this.#checkSeq) return;
      this.updateErrorMessage =
        err instanceof Error ? err.message : String(err);
    } finally {
      if (seq === this.#checkSeq) {
        this.isCheckingUpdate = false;
      }
    }
  }
}
