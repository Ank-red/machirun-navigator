/** デスクトップアプリ専用ソフトウェア自動更新アダプタ（@ankred/toolkit-ui/updater 利用・Tauri 動的分離） */

import {
  ALLOWED_RELEASE_DOWNLOAD_HOSTS,
  classifyVersionUpgrade,
  compareReleaseSemver,
  createUpdateController,
  formatByteSize,
  parseSemverTag,
  selectUpdateEndpointsFromReleases,
  validateReleaseDownloadUrl,
} from "@ankred/toolkit-ui/updater";
import type {
  UpdateBackendCheckResult,
  UpdateCheckOutcome,
  UpdateController,
} from "@ankred/toolkit-ui/updater";
import {
  IS_TAURI,
  IS_TAURI_BUILD,
  TAURI_ONLY_ERROR_MESSAGE,
} from "./platform.ts";
import type {
  UpdateChannel,
  UpdateCheckSummary,
  UpdateProgressEvent,
  UpdateScope,
} from "./types.ts";

export {
  ALLOWED_RELEASE_DOWNLOAD_HOSTS,
  classifyVersionUpgrade,
  compareReleaseSemver,
  formatByteSize,
  parseSemverTag,
  selectUpdateEndpointsFromReleases,
  validateReleaseDownloadUrl,
};

const CHANNEL_STORAGE_KEY = "machirun_navigator_update_channel";

const STABLE_ENDPOINT =
  "https://github.com/Ank-red/machirun-navigator/releases/latest/download/latest.json";

const GITHUB_RELEASES_API =
  "https://api.github.com/repos/Ank-red/machirun-navigator/releases?per_page=100";

const EVENT_UPDATE_PROGRESS = "navigator://update-progress";

function isDesktopSupported(): boolean {
  return IS_TAURI_BUILD && IS_TAURI;
}

/**
 * 共通ヘッドレス更新コントローラ（`@ankred/toolkit-ui/updater`）のアプリインスタンス
 *
 * `@tauri-apps/*` は `IS_TAURI_BUILD && IS_TAURI` ガード後の動的 `import()` のみで読み込む。
 */
export const updaterController: UpdateController = createUpdateController({
  appVersion: __APP_VERSION__,
  channelStorageKey: CHANNEL_STORAGE_KEY,
  releasesApiUrl: GITHUB_RELEASES_API,
  stableFallbackEndpoint: STABLE_ENDPOINT,
  isSupported: isDesktopSupported,
  checkEndpoint: async (endpoint) => {
    if (typeof __IS_TAURI_BUILD__ === "boolean" && !__IS_TAURI_BUILD__) {
      throw new Error(TAURI_ONLY_ERROR_MESSAGE);
    }
    if (!IS_TAURI) {
      throw new Error(TAURI_ONLY_ERROR_MESSAGE);
    }
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<UpdateBackendCheckResult>("check_update_with_endpoint", {
      endpoint,
    });
  },
  installEndpoint: async ({ endpoint, expectedVersion, onProgress }) => {
    if (typeof __IS_TAURI_BUILD__ === "boolean" && !__IS_TAURI_BUILD__) {
      throw new Error(TAURI_ONLY_ERROR_MESSAGE);
    }
    if (!IS_TAURI) {
      throw new Error(TAURI_ONLY_ERROR_MESSAGE);
    }
    const [{ invoke }, { listen }] = await Promise.all([
      import("@tauri-apps/api/core"),
      import("@tauri-apps/api/event"),
    ]);
    const unlisten = await listen<UpdateProgressEvent>(
      EVENT_UPDATE_PROGRESS,
      (event) => {
        onProgress?.(event.payload);
      },
    );
    try {
      return await invoke<{ readonly shouldRelaunch: boolean }>(
        "install_update_with_endpoint",
        { endpoint, expectedVersion },
      );
    } finally {
      unlisten();
    }
  },
  relaunchApp: async () => {
    if (typeof __IS_TAURI_BUILD__ === "boolean" && !__IS_TAURI_BUILD__) return;
    if (!IS_TAURI) return;
    const { relaunch } = await import("@tauri-apps/plugin-process");
    await relaunch();
  },
});

function toSummary(outcome: UpdateCheckOutcome): UpdateCheckSummary {
  return {
    sameMajor: outcome.sameMajor
      ? {
          version: outcome.sameMajor.version,
          body: outcome.sameMajor.body,
          date: outcome.sameMajor.date,
        }
      : null,
    majorUpgrade: outcome.majorUpgrade
      ? {
          version: outcome.majorUpgrade.version,
          body: outcome.majorUpgrade.body,
          date: outcome.majorUpgrade.date,
        }
      : null,
  };
}

/** 更新チャンネルの取得 */
export function getUpdateChannel(): UpdateChannel {
  return updaterController.getChannel();
}

/** 更新チャンネルの設定 */
export function setUpdateChannel(channel: UpdateChannel): void {
  updaterController.setChannel(channel);
}

/** 直近の更新確認案内メッセージ */
export function getLastUpdateCheckNotice(): string {
  return updaterController.getLastCheckNotice();
}

/** 更新候補を確認する（古い世代応答時は `stale: true` を返す） */
export async function checkAllUpdates(
  channel?: UpdateChannel,
  throwOnError: boolean = false,
): Promise<{
  readonly summary: UpdateCheckSummary;
  readonly notice: string;
  readonly stale: boolean;
}> {
  const outcome = await updaterController.check(channel, { throwOnError });
  return {
    summary: toSummary(outcome),
    notice: outcome.notice,
    stale: outcome.stale,
  };
}

/** 承認済みの更新をダウンロード・適用する */
export async function downloadAndInstallUpdate(
  onProgress?: (progress: UpdateProgressEvent) => void,
  scope: UpdateScope = "same-major",
): Promise<void> {
  await updaterController.install(scope, onProgress);
}
