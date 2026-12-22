/** 自動アップデータおよび SemVer 解析ロジックの単体テスト */

import { describe, expect, test } from "bun:test";
import { validateReleaseDownloadUrl } from "../src/core/releaseSemver.ts";
import {
  classifyVersionUpgrade,
  selectUpdateEndpointsFromReleases,
} from "../src/core/updater.ts";

describe("updater & releaseSemver", () => {
  test("バージョン更新スコープを同一メジャー／メジャー引き上げで分類する", () => {
    expect(classifyVersionUpgrade("1.0.0-pre.1", "1.0.0")).toBe("same-major");
    expect(classifyVersionUpgrade("1.0.0", "2.0.0")).toBe("major");
    expect(classifyVersionUpgrade("1.2.0", "1.1.0")).toBeNull();
  });

  test("Releases JSON から同一メジャー更新と大型更新を分離解決する", () => {
    const releases = [
      {
        tag_name: "v1.1.0",
        draft: false,
        prerelease: false,
        published_at: "2026-02-01T00:00:00Z",
        assets: [
          {
            name: "latest.json",
            browser_download_url:
              "https://github.com/Ank-red/machirun-navigator/releases/download/v1.1.0/latest.json",
          },
        ],
      },
      {
        tag_name: "v2.0.0",
        draft: false,
        prerelease: false,
        published_at: "2026-03-01T00:00:00Z",
        assets: [
          {
            name: "latest.json",
            browser_download_url:
              "https://github.com/Ank-red/machirun-navigator/releases/download/v2.0.0/latest.json",
          },
        ],
      },
    ];
    const selected = selectUpdateEndpointsFromReleases(
      releases,
      "stable",
      "1.0.0",
    );
    expect(selected.sameMajorTag).toBe("v1.1.0");
    expect(selected.majorUpgradeTag).toBe("v2.0.0");
  });

  test("ダウンロード URL が https かつ許可ホストのみを通過させる", () => {
    expect(
      validateReleaseDownloadUrl(
        "https://github.com/Ank-red/machirun-navigator/releases/download/v1.0.2/app_x64-setup.exe",
      ),
    ).not.toBeNull();
    expect(
      validateReleaseDownloadUrl("https://evil.example/app_x64-setup.exe"),
    ).toBeNull();
    expect(
      validateReleaseDownloadUrl(
        "http://github.com/Ank-red/machirun-navigator/releases/download/v1.0.2/app_x64-setup.exe",
      ),
    ).toBeNull();
  });
});
