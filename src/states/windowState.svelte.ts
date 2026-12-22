/** Tauri ボーダーレスウィンドウ操作アダプタの共有インスタンス管理 */

import { createTauriWindowAdapter } from "@ankred/toolkit-ui/tauri";
import type { TitlebarWindowAdapter } from "@ankred/toolkit-ui/types";

/** タイトルバーおよびアプリ全体で共有する Tauri ウィンドウ操作アダプタ */
export const tauriWindow: TitlebarWindowAdapter = createTauriWindowAdapter();
