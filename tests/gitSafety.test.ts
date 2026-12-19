/** layers/ および public/local-map/ が Git 追跡・ステージ対象外であることを機械検証する安全テスト */

import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";

const REPO_ROOT = resolve(import.meta.dir, "..");

function runGit(args: string[]): string {
  const proc = Bun.spawnSync(["git", "-C", REPO_ROOT, ...args], {
    stdout: "pipe",
    stderr: "pipe",
  });
  if (proc.exitCode !== 0) {
    throw new Error(proc.stderr.toString("utf8") || "git command failed");
  }
  return proc.stdout.toString("utf8");
}

function isProtectedPath(filePath: string): boolean {
  const normalized = filePath.replaceAll("\\", "/").replace(/^\.\//, "");
  return (
    normalized === "layers" ||
    normalized.startsWith("layers/") ||
    normalized === "public/local-map" ||
    normalized.startsWith("public/local-map/")
  );
}

describe("gitSafety", () => {
  test("git ls-files に layers/ および public/local-map/ が含まれない", () => {
    const output = runGit(["ls-files"]);
    const tracked = output
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    const leaked = tracked.filter(isProtectedPath);
    expect(leaked).toEqual([]);
  });

  test("git status --porcelain に layers/ および public/local-map/ が含まれない", () => {
    const output = runGit(["status", "--porcelain"]);
    const paths = output
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => line.slice(3).trim());
    const leaked = paths.filter(isProtectedPath);
    expect(leaked).toEqual([]);
  });
});
