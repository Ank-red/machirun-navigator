/** 構造美・アクセシビリティ・単一 DOM レスポンシブ・フォント・数値整列の自動検査テスト */

import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const REPO_ROOT = resolve(import.meta.dir, "..");
const SRC_ROOT = resolve(REPO_ROOT, "src");

const FORBIDDEN_EXTERNAL_FONT_CDN_PATTERNS = [
  /fonts\.googleapis\.com/i,
  /fonts\.gstatic\.com/i,
  /cdn\.jsdelivr\.net\/npm\/beercss/i,
  /use\.typekit\.net/i,
];

function collectSourceFiles(dir: string): string[] {
  const results: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const info = statSync(full);
    if (info.isDirectory()) {
      results.push(...collectSourceFiles(full));
    } else if (/\.(svelte|ts|css|html)$/.test(name)) {
      results.push(full);
    }
  }
  return results;
}

function readRepoFile(relPath: string): string {
  return readFileSync(resolve(REPO_ROOT, relPath), "utf8");
}

function extractHeadingLevels(source: string): number[] {
  const levels: number[] = [];
  const regex = /<h([1-6])\b/gi;
  for (const match of source.matchAll(regex)) {
    levels.push(Number(match[1]));
  }
  return levels;
}

function hasHeadingSkip(levels: readonly number[]): boolean {
  for (let i = 1; i < levels.length; i += 1) {
    const prev = levels[i - 1] ?? 1;
    const curr = levels[i] ?? 1;
    if (curr - prev > 1) {
      return true;
    }
  }
  return false;
}

describe("構造美・アクセシビリティ自動検査", () => {
  test("index.html に div#app が存在せず src/main.ts が document.body 直下にマウントする", () => {
    const indexHtml = readRepoFile("index.html");
    const mainTs = readRepoFile("src/main.ts");

    expect(indexHtml).not.toMatch(/<div[^>]+id=["']app["']/i);
    expect(indexHtml).not.toMatch(/\bid=["']app["']/i);
    expect(mainTs).toContain("target: document.body");
  });

  test("見出し階層（h1→h2→h3→h4）に飛び越しがない", () => {
    const barHeader = readRepoFile("src/components/BarHeader.svelte");
    const mapView = readRepoFile("src/views/Map.svelte");
    const settingsDialog = readRepoFile("src/views/AppSettingsDialog.svelte");
    const desktopCard = readRepoFile("src/views/DesktopSettingsCard.svelte");

    // ページ最上位 h1 が BarHeader に存在すること
    expect(extractHeadingLevels(barHeader)).toEqual([1]);
    // 補助ドロワー見出しが h2 であること
    expect(extractHeadingLevels(mapView)).toEqual([2]);
    // 設定ダイアログ（h2 -> h3）内の見出しが h4 であること
    expect(extractHeadingLevels(settingsDialog).every((lv) => lv === 4)).toBe(
      true,
    );
    // DesktopSettingsCard は直書き h5/h6 を持たず、文脈に応じて h3 / h4 を描画すること
    expect(extractHeadingLevels(desktopCard)).toEqual([]);
    expect(desktopCard).toContain('section === "all" ? 3 : 4');
    expect(desktopCard).toContain("<svelte:element this={headingTag}");

    // 全ルートおよび設定ダイアログ構成の見出しシーケンスに飛び越しが無いこと
    const mainRouteLevels = [
      ...extractHeadingLevels(barHeader),
      ...extractHeadingLevels(mapView),
      3,
    ];
    expect(hasHeadingSkip(mainRouteLevels)).toBe(false);

    const settingsRouteLevels = [
      ...extractHeadingLevels(barHeader),
      2,
      3,
      ...extractHeadingLevels(settingsDialog),
      4,
    ];
    expect(hasHeadingSkip(settingsRouteLevels)).toBe(false);

    // src/ 配下の全 .svelte に h5 / h6 の飛び越し直書きが無いこと
    const svelteFiles = collectSourceFiles(SRC_ROOT).filter((file) =>
      file.endsWith(".svelte"),
    );
    for (const file of svelteFiles) {
      const content = readFileSync(file, "utf8");
      const levels = extractHeadingLevels(content);
      const rel = relative(REPO_ROOT, file).replaceAll("\\", "/");
      expect(
        levels.some((lv) => lv >= 5),
        `${rel} に h5/h6 が含まれています`,
      ).toBe(false);
    }
  });

  test("PC・モバイルで二重 <nav> タブバーを持たない単一 DOM レスポンシブ構成である", () => {
    const appNavBar = readRepoFile("src/components/AppNavBar.svelte");
    const appShell = readRepoFile("src/App.svelte");
    const barHeader = readRepoFile("src/components/BarHeader.svelte");

    expect((appNavBar.match(/<nav\b/gi) ?? []).length).toBe(1);
    expect(appNavBar).not.toContain("display: none");
    expect((appShell.match(/<nav\b/gi) ?? []).length).toBe(0);
    expect((barHeader.match(/<nav\b/gi) ?? []).length).toBe(0);
  });

  test("CSS に :focus-visible フォーカスリングと prefers-reduced-motion が存在する", () => {
    const appCss = readRepoFile("src/app.css");
    const searchPanel = readRepoFile("src/views/MapSearchPanel.svelte");

    expect(appCss).toContain(":focus-visible");
    expect(appCss).toMatch(/outline\s*:\s*2px\s+solid/);
    expect(appCss).toContain("@media (prefers-reduced-motion: reduce)");
    expect(searchPanel).toContain(".search-pill:focus-within");
  });

  test("Noto Sans JP Variable と Monaspace Neon (calt/tnum) が同梱読込され外部フォント CDN が存在しない", () => {
    const mainTs = readRepoFile("src/main.ts");
    const appCss = readRepoFile("src/app.css");
    const indexHtml = readRepoFile("index.html");

    expect(mainTs).toContain('import "@fontsource-variable/noto-sans-jp"');
    expect(mainTs).toContain('import "@fontsource/monaspace-neon"');
    expect(appCss).toContain('"Noto Sans JP Variable"');
    expect(appCss).toContain('"Monaspace Neon"');
    expect(appCss).toContain('"calt" 1');
    expect(appCss).toContain('"tnum" 1');
    expect(appCss).toContain("font-variant-numeric: tabular-nums");

    const targets = [
      { rel: "index.html", content: indexHtml },
      ...collectSourceFiles(SRC_ROOT).map((file) => ({
        rel: relative(REPO_ROOT, file).replaceAll("\\", "/"),
        content: readFileSync(file, "utf8"),
      })),
    ];

    for (const target of targets) {
      for (const pattern of FORBIDDEN_EXTERNAL_FONT_CDN_PATTERNS) {
        expect(
          pattern.test(target.content),
          `${target.rel} に禁止された外部フォント CDN (${pattern}) が含まれています`,
        ).toBe(false);
      }
    }
  });

  test("座標・距離・件数・バージョン表示が tabular-nums 対応の共通 mono クラスを使用している", () => {
    const appCss = readRepoFile("src/app.css");
    const barHeader = readRepoFile("src/components/BarHeader.svelte");
    const desktopCard = readRepoFile("src/views/DesktopSettingsCard.svelte");
    const hudBanner = readRepoFile("src/views/MapNavHudBanner.svelte");
    const searchPanel = readRepoFile("src/views/MapSearchPanel.svelte");

    expect(appCss).toContain(".ank-version-text");
    expect(barHeader).toContain("update-label-full mono");
    expect(barHeader).toContain("update-label-short mono");
    expect(desktopCard).not.toContain("mono-text");
    expect(desktopCard).toContain("small-text mono");
    expect(desktopCard).toContain('class="mono"');
    expect(hudBanner).toContain("hud-distance mono");
    expect(hudBanner).toContain("small-text error-text mono");
    expect(searchPanel).toContain("results.length");
    expect(searchPanel).toContain('class="mono"');
  });
});
