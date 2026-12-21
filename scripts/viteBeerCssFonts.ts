/** BeerCSS 同梱 CSS から未使用アイコン書体定義と外部 CDN フォールバックを除去する Vite プラグイン */

import type { Plugin } from "vite";

/** 除去対象の未使用 Material Symbols ファミリ名パターン */
const UNUSED_FONT_FACE_PATTERN =
  /@font-face\s*\{[^{}]*font-family\s*:\s*["']?Material Symbols (?:Rounded|Sharp|Subset)["']?\s*;[^{}]*\}/gi;

/** `src:` 内から `cdn.jsdelivr.net` へのフォールバック URL 項目を除去するパターン */
const JSDELIVR_FALLBACK_PATTERN =
  /,\s*url\(\s*["']?https:\/\/cdn\.jsdelivr\.net\/[^)"']+["']?\s*\)(?:\s*format\(\s*["'][^"']*["']\s*\))?/gi;

/** 対象 BeerCSS CSS ファイルのパス判定パターン */
const BEERCSS_CSS_PATH_PATTERN =
  /\/node_modules\/beercss\/dist\/cdn\/beer(?:\.min)?\.css$/i;

/**
 * BeerCSS CSS 文字列から未使用の `@font-face` と CDN フォールバック URL を取り除く
 *
 * `Material Symbols Outlined` のローカル `url(material-symbols-outlined.woff2)` は保持する。
 *
 * @param css 変換対象の CSS 本文
 * @returns 整理済みの CSS 本文
 */
export function sanitizeBeerCssFonts(css: string): string {
  return css
    .replace(UNUSED_FONT_FACE_PATTERN, "")
    .replace(JSDELIVR_FALLBACK_PATTERN, "");
}

/**
 * `beercss/dist/cdn/beer(.min).css` に対して事前フォント整理を適用する Vite プラグイン
 *
 * @returns `enforce: "pre"` 設定済みの Vite プラグイン
 */
export function beerCssFontSanitizerPlugin(): Plugin {
  return {
    name: "machirun-navigator-beercss-font-sanitizer",
    enforce: "pre",
    transform(code, id) {
      const normalized = id.replaceAll("\\", "/").split("?")[0] ?? "";
      if (!BEERCSS_CSS_PATH_PATTERN.test(normalized)) {
        return null;
      }
      const sanitized = sanitizeBeerCssFonts(code);
      if (sanitized === code) {
        return null;
      }
      return {
        code: sanitized,
        map: null,
      };
    },
  };
}
