/** Tauri ボーダーレスウィンドウ操作アダプタの遅延読み込み・共有状態管理 */

import type { TitlebarWindowAdapter } from "@ankred/toolkit-ui/types";
import { IS_TAURI } from "../core/platform.ts";

/** タイトルバーおよびアプリ全体で共有する Tauri ウィンドウ操作アダプタ状態 */
export const windowState = $state<{ adapter: TitlebarWindowAdapter | null }>({
  adapter: null,
});

if (
  !(typeof __IS_TAURI_BUILD__ === "boolean" && !__IS_TAURI_BUILD__) &&
  IS_TAURI
) {
  void import("@ankred/toolkit-ui/tauri").then(
    ({ createTauriWindowAdapter }) => {
      windowState.adapter = createTauriWindowAdapter();
    },
  );
}
