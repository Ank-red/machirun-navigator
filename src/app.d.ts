/** アプリ共通のグローバル型参照定義（Svelte / Vite / @ankred/toolkit-dev env / BeerCSS） */

/// <reference types="svelte" />
/// <reference types="vite/client" />
/// <reference types="@ankred/toolkit-dev/env" />

import type {} from "beercss";

declare global {
  interface AnkredAppEnvOverrides {
    changelog: AppFlatCommitEntry[];
  }

  interface ImportMetaEnv {
    /** 任意のリモート MapManifestV2 配信 URL（HTTPS または同一オリジン相対パス） */
    readonly VITE_MAP_MANIFEST_URL?: string;
    /** 任意のテレメトリ受信 HTTPS Drop Box URL */
    readonly VITE_TELEMETRY_DROPBOX_URL?: string;
  }

  interface ImportMeta {
    readonly env: ImportMetaEnv;
  }
}
