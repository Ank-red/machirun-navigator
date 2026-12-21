/** Tauri デスクトップ専用：SteamVR オーバーレイ状態管理・設定保存・パネル同期 */

import type { UnlistenFn } from "@tauri-apps/api/event";
import {
  IS_TAURI,
  readStorageString,
  writeStorageString,
} from "../core/platform.ts";
import {
  buildNavigatorVrPanelState,
  defaultVrOverlayConfig,
  defaultVrOverlayStatus,
  getVrOverlayStatus,
  listenVrOverlayAction,
  listenVrOverlayConfigChanged,
  listenVrOverlayError,
  listenVrOverlayStatus,
  normalizeVrOverlayConfig,
  renderVrOverlayPreview,
  startVrOverlay,
  stopVrOverlay,
  switchVrOverlayPeer,
  syncVrOverlayPanel,
  updateVrOverlayConfig,
} from "../core/vrOverlay.ts";
import type {
  PanelPlacement,
  VrOverlayConfig,
  VrOverlayStatus,
} from "../core/vrOverlay.ts";
import { desktopState } from "./desktopState.svelte.ts";
import {
  getActiveDestinationLabel,
  handleVrOverlayAction,
  navState,
} from "./navigatorState.svelte.ts";

const VR_CONFIG_STORAGE_KEY = "machirun_navigator_vr_overlay_config";

function loadSavedVrConfig(): VrOverlayConfig {
  const raw = readStorageString(VR_CONFIG_STORAGE_KEY);
  if (!raw) return defaultVrOverlayConfig();
  try {
    return normalizeVrOverlayConfig(
      JSON.parse(raw) as Partial<VrOverlayConfig>,
    );
  } catch {
    return defaultVrOverlayConfig();
  }
}

function saveVrConfig(config: VrOverlayConfig): void {
  writeStorageString(VR_CONFIG_STORAGE_KEY, JSON.stringify(config));
}

const initialConfig = loadSavedVrConfig();

/** VR オーバーレイのリアクティブ状態（非 Tauri では常に停止固定） */
export const vrOverlayState = $state({
  config: initialConfig as VrOverlayConfig,
  status: defaultVrOverlayStatus(initialConfig) as VrOverlayStatus,
  previewDataUrl: "",
  isBusy: false,
  isRenderingPreview: false,
  errorMessage: "",
});

let lastSyncedPanelJson = "";
let previewTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Tauri 起動時に VR オーバーレイの状態取得・イベント購読・初回プレビュー描画を開始する
 */
export function initializeVrOverlay(): () => void {
  if (!IS_TAURI) return () => {};

  let disposed = false;
  const unlisteners: UnlistenFn[] = [];

  const trackUnlisten = (promise: Promise<UnlistenFn>): void => {
    promise
      .then((unlisten) => {
        if (disposed) unlisten();
        else unlisteners.push(unlisten);
      })
      .catch(() => {});
  };

  void getVrOverlayStatus(
    $state.snapshot(vrOverlayState.config) as VrOverlayConfig,
  )
    .then((status) => {
      if (!disposed) {
        vrOverlayState.status = status;
      }
    })
    .catch(() => {});

  trackUnlisten(
    listenVrOverlayStatus((nextStatus) => {
      if (disposed) return;
      vrOverlayState.status = nextStatus;
      scheduleVrPreviewRefresh();
    }),
  );

  trackUnlisten(
    listenVrOverlayConfigChanged((nextConfig) => {
      if (disposed) return;
      const normalized = normalizeVrOverlayConfig(nextConfig);
      vrOverlayState.config = normalized;
      saveVrConfig(normalized);
      scheduleVrPreviewRefresh();
    }),
  );

  trackUnlisten(
    listenVrOverlayError((message) => {
      if (disposed) return;
      vrOverlayState.errorMessage = message;
    }),
  );

  trackUnlisten(
    listenVrOverlayAction((action) => {
      if (disposed) return;
      handleVrOverlayAction(action);
      syncVrOverlayPanelNow();
    }),
  );

  syncVrOverlayPanelNow();
  void refreshVrOverlayPreview();

  return () => {
    disposed = true;
    for (const unlisten of unlisteners) {
      unlisten();
    }
    if (previewTimer !== null) {
      clearTimeout(previewTimer);
      previewTimer = null;
    }
  };
}

/** 現在のナビ状態を Rust 側 VR パネルへ差分同期する */
export function syncVrOverlayPanelNow(): void {
  if (!IS_TAURI) return;
  const panel = buildNavigatorVrPanelState({
    routePlan: navState.routePlan,
    routeProgress: navState.routeProgress,
    destinationLabel: getActiveDestinationLabel(),
    travelMode: navState.travelMode,
    orientationMode: navState.orientationMode,
    currentPosition: navState.currentPosition,
    oscListening: desktopState.oscListening,
    canReroute: Boolean(navState.routeGoalId),
  });
  const serialized = JSON.stringify(panel);
  if (serialized === lastSyncedPanelJson) return;
  lastSyncedPanelJson = serialized;

  void syncVrOverlayPanel(panel)
    .then(() => {
      scheduleVrPreviewRefresh();
    })
    .catch(() => {});
}

/** VR オーバーレイの開始／停止を切り替える */
export async function toggleVrOverlayRunning(): Promise<void> {
  if (!IS_TAURI || vrOverlayState.isBusy) return;
  vrOverlayState.isBusy = true;
  vrOverlayState.errorMessage = "";
  try {
    if (!vrOverlayState.status.running) {
      const cfg = normalizeVrOverlayConfig(
        $state.snapshot(vrOverlayState.config) as VrOverlayConfig,
      );
      vrOverlayState.config = cfg;
      saveVrConfig(cfg);
      vrOverlayState.status = await startVrOverlay(cfg);
    } else {
      vrOverlayState.status = await stopVrOverlay();
    }
    await refreshVrOverlayPreview();
  } catch (err) {
    vrOverlayState.errorMessage =
      err instanceof Error ? err.message : String(err);
  } finally {
    vrOverlayState.isBusy = false;
  }
}

/** パネル配置方式（左手首 / 視界固定）を切り替えて保存・反映する */
export async function selectVrOverlayPlacement(
  placement: PanelPlacement,
): Promise<void> {
  if (!IS_TAURI || vrOverlayState.isBusy) return;
  vrOverlayState.isBusy = true;
  vrOverlayState.errorMessage = "";
  try {
    const nextConfig = normalizeVrOverlayConfig({
      ...($state.snapshot(vrOverlayState.config) as VrOverlayConfig),
      placement,
    });
    vrOverlayState.config = nextConfig;
    saveVrConfig(nextConfig);
    vrOverlayState.status = await updateVrOverlayConfig(nextConfig);
    await refreshVrOverlayPreview();
  } catch (err) {
    vrOverlayState.errorMessage =
      err instanceof Error ? err.message : String(err);
  } finally {
    vrOverlayState.isBusy = false;
  }
}

/** 同一手の別対応アプリへ表示タブを切り替える */
export async function switchVrPeerApp(targetAppId: string): Promise<void> {
  if (!IS_TAURI) return;
  try {
    await switchVrOverlayPeer(targetAppId);
  } catch (err) {
    vrOverlayState.errorMessage =
      err instanceof Error ? err.message : String(err);
  }
}

/** VR パネルのライブ PNG プレビュー画像を更新する */
export async function refreshVrOverlayPreview(): Promise<void> {
  if (!IS_TAURI || vrOverlayState.isRenderingPreview) return;
  vrOverlayState.isRenderingPreview = true;
  try {
    const cfg = vrOverlayState.status.running
      ? undefined
      : ($state.snapshot(vrOverlayState.config) as VrOverlayConfig);
    vrOverlayState.previewDataUrl = await renderVrOverlayPreview(cfg);
  } catch {
    // プレビュー一時失敗は無視
  } finally {
    vrOverlayState.isRenderingPreview = false;
  }
}

function scheduleVrPreviewRefresh(): void {
  if (!IS_TAURI) return;
  if (previewTimer !== null) {
    clearTimeout(previewTimer);
  }
  previewTimer = setTimeout(() => {
    previewTimer = null;
    void refreshVrOverlayPreview();
  }, 240);
}
