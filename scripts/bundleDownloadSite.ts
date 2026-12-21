/** 配布サイトビルド出力 dist-site/ を dist/download/ へクリーンコピーし不要データの混入を防ぐ補助スクリプト */

import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { resolve } from "node:path";

const DIST_DIR_NAME = "dist";
const DIST_SITE_DIR_NAME = "dist-site";
const DOWNLOAD_SUBDIR_NAME = "download";
const LOCAL_MAP_DIR_NAME = "local-map";
const INDEX_FILE_NAME = "index.html";

/**
 * 配布サイト出力 `dist-site/` を `dist/download/` へ配置し、未公開ローカル地図の非混入と必須ファイル存在を検証する
 */
function main(): void {
  const rootDir = resolve(import.meta.dir, "..");
  const distDir = resolve(rootDir, DIST_DIR_NAME);
  const distSiteDir = resolve(rootDir, DIST_SITE_DIR_NAME);
  const downloadDir = resolve(distDir, DOWNLOAD_SUBDIR_NAME);
  const downloadIndexPath = resolve(downloadDir, INDEX_FILE_NAME);
  const forbiddenPaths = [
    resolve(distDir, LOCAL_MAP_DIR_NAME),
    resolve(downloadDir, LOCAL_MAP_DIR_NAME),
  ];

  if (!existsSync(distSiteDir)) {
    console.error(
      `[bundle:download] ${DIST_SITE_DIR_NAME}/ が見つかりません。先に build:site を実行してください。`,
    );
    process.exit(1);
  }

  mkdirSync(distDir, { recursive: true });
  rmSync(downloadDir, { recursive: true, force: true });
  cpSync(distSiteDir, downloadDir, { recursive: true });

  for (const target of forbiddenPaths) {
    if (existsSync(target)) {
      rmSync(target, { recursive: true, force: true });
    }
  }

  if (!existsSync(downloadIndexPath)) {
    console.error(
      `[bundle:download] ${DIST_DIR_NAME}/${DOWNLOAD_SUBDIR_NAME}/${INDEX_FILE_NAME} が生成されませんでした。`,
    );
    process.exit(1);
  }

  console.log(
    `[bundle:download] ${DIST_SITE_DIR_NAME}/ を ${DIST_DIR_NAME}/${DOWNLOAD_SUBDIR_NAME}/ へ配置し、混入ゼロを検証しました。`,
  );
}

main();
