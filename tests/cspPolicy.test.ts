/** Tauri WebView CSP 設定からワイルドカードスキームを排除し実利用オリジンのみ許可することを検証するテスト */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  CLOUD_MAP_CATALOG_URL,
  CLOUD_TELEMETRY_ENDPOINT_URL,
  CLOUD_TELEMETRY_PUBKEY_URL,
} from "../src/core/cloudConfig.ts";
import { ALLOWED_RELEASE_DOWNLOAD_HOSTS } from "@ankred/toolkit-ui/updater";

const TAURI_CONFIG_PATH = resolve(
  import.meta.dir,
  "..",
  "src-tauri",
  "tauri.conf.json",
);

const FORBIDDEN_WILDCARD_SOURCES = new Set(["*", "https:", "http:"]);

function parseCspDirectives(csp: string): Map<string, string[]> {
  const directives = new Map<string, string[]>();
  for (const rawPart of csp.split(";")) {
    const part = rawPart.trim();
    if (!part) continue;
    const tokens = part.split(/\s+/);
    const name = tokens[0]?.toLowerCase();
    if (!name) continue;
    directives.set(name, tokens.slice(1));
  }
  return directives;
}

function loadCspDirectives(): Map<string, string[]> {
  const raw = readFileSync(TAURI_CONFIG_PATH, "utf8");
  const config = JSON.parse(raw) as {
    app?: { security?: { csp?: string } };
  };
  const csp = config.app?.security?.csp;
  expect(typeof csp).toBe("string");
  expect((csp ?? "").trim().length).toBeGreaterThan(0);
  return parseCspDirectives(csp ?? "");
}

describe("Tauri CSP セキュリティ検証", () => {
  test("全ディレクティブに * / https: / http: の単独ワイルドカードが存在しない", () => {
    const directives = loadCspDirectives();
    expect(directives.size).toBeGreaterThan(0);
    for (const [name, sources] of directives.entries()) {
      const bad = sources.filter((src) =>
        FORBIDDEN_WILDCARD_SOURCES.has(src.toLowerCase()),
      );
      expect(bad, `${name} にワイルドカードが含まれています`).toEqual([]);
    }
  });

  test("connect-src が実利用オリジンのみに限定され不要な data: / blob: を含まない", () => {
    const directives = loadCspDirectives();
    const connectSrc = directives.get("connect-src") ?? [];
    const expectedOrigins = [
      new URL(CLOUD_MAP_CATALOG_URL).origin,
      new URL(CLOUD_TELEMETRY_ENDPOINT_URL).origin,
      new URL(CLOUD_TELEMETRY_PUBKEY_URL).origin,
      "https://api.github.com",
      ...[...ALLOWED_RELEASE_DOWNLOAD_HOSTS].map((host) => `https://${host}`),
    ];

    for (const required of [
      "'self'",
      "ipc:",
      "http://ipc.localhost",
      "https://ipc.localhost",
      ...expectedOrigins,
    ]) {
      expect(connectSrc).toContain(required);
    }
    expect(connectSrc).not.toContain("data:");
    expect(connectSrc).not.toContain("blob:");
  });

  test("img-src がローカル・Tauri asset・クラウド地図配信元のみを許可する", () => {
    const directives = loadCspDirectives();
    const imgSrc = directives.get("img-src") ?? [];
    expect(imgSrc).toEqual([
      "'self'",
      "data:",
      "blob:",
      "asset:",
      "http://asset.localhost",
      "https://asset.localhost",
      new URL(CLOUD_MAP_CATALOG_URL).origin,
    ]);
  });

  test("script-src / font-src / object-src / base-uri / frame-ancestors が安全側に固定されている", () => {
    const directives = loadCspDirectives();
    const scriptSrc = directives.get("script-src") ?? [];
    expect(scriptSrc).toContain("'self'");
    expect(scriptSrc).not.toContain("'unsafe-inline'");
    expect(scriptSrc).not.toContain("'unsafe-eval'");
    expect(scriptSrc).not.toContain("'wasm-unsafe-eval'");

    expect(directives.get("font-src")).toEqual(["'self'", "data:"]);
    expect(directives.get("object-src")).toEqual(["'none'"]);
    expect(directives.get("base-uri")).toEqual(["'self'"]);
    expect(directives.get("frame-ancestors")).toEqual(["'none'"]);
  });
});
