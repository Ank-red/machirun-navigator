/** Tauri デスクトップ専用：SteamVR オーバーレイ状態管理・設定保存・ミニマップ Raw RGBA 同期 */

import { geoToWorld } from "@ankred/toolkit-machirun/geo";
import {
  clearMiniMapCanvasCache,
  computeAutoZoomMiniMapViewport,
  renderNavigationMiniMapRgba,
} from "@ankred/toolkit-machirun/vr-minimap";
import type { UnlistenFn } from "@tauri-apps/api/event";
import {
  IS_TAURI,
  readStorageString,
  writeStorageString,
} from "../core/platform.ts";
import {
  bucketMiniMapSpeedMps,
  createVrMiniMapRenderSnapshot,
  packMiniMapRawFrame,
  resolveVrMiniMapSize,
  shouldExecuteVrPreviewRefresh,
  shouldRenderVrMiniMapForState,
  shouldRerenderVrMiniMap,
  VR_MINIMAP_SYNC_INTERVAL_MS,
  VR_PREVIEW_REFRESH_INTERVAL_MS,
} from "../core/vrMiniMapSync.ts";
import type { VrMiniMapRenderSnapshot } from "../core/vrMiniMapSync.ts";
import {
  buildNavigatorVrPanelState,
  defaultVrOverlayConfig,
  defaultVrOverlayStatus,
  getVrOverlayStatus,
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
  updateVrOverlayMiniMapRaw,
  VR_HEAD_LOCKED_PLACEMENT_OPTIONS,
} from "../core/vrOverlay.ts";
import type {
  MountPreset,
  PanelPlacement,
  VrHeadLockedPlacementOptionId,
  VrOverlayConfig,
  VrOverlayStatus,
} from "../core/vrOverlay.ts";
import { desktopState } from "./desktopState.svelte.ts";
import {
  getActiveDestinationLabel,
  getNavigatorRoadGraph,
  navState,
} from "./navigatorState.svelte.ts";

const VR_CONFIG_STORAGE_KEY = "machirun_navigator_vr_overlay_config";

const initialConfig = loadSavedVrConfig();

/** VR オーバーレイのリアクティブ状態（非 Tauri では常に停止固定） */
export const vrOverlayState = $state({
  config: initialConfig as VrOverlayConfig,
  status: defaultVrOverlayStatus(initialConfig) as VrOverlayStatus,
  previewDataUrl: "",
  previewVisible: false,
  isBusy: false,
  isRenderingPreview: false,
  errorMessage: "",
});

let lastSyncedPanelJson = "";
let lastMiniMapSnapshot: VrMiniMapRenderSnapshot | null = null;
let lastMiniMapZoom: number | undefined = undefined;
let lastMiniMapSyncAtMs = 0;
let lastPreviewRefreshAtMs = 0;
let miniMapThrottleTimer: ReturnType<typeof setTimeout> | null = null;
let previewTimer: ReturnType<typeof setTimeout> | null = null;
let vrIpcQueue: Promise<void> = Promise.resolve();

/**
 * Tauri 起動時に VR オーバーレイの状態取得・イベント購読を開始する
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
        const wasVisible = isMiniMapRenderActive();
        vrOverlayState.status = status;
        if (!wasVisible && isMiniMapRenderActive()) {
          syncVrOverlayPanelNow({ forceMiniMap: true });
        }
      }
    })
    .catch(() => {});

  trackUnlisten(
    listenVrOverlayStatus((nextStatus) => {
      if (disposed) return;
      const wasVisible = isMiniMapRenderActive();
      vrOverlayState.status = nextStatus;
      if (!wasVisible && isMiniMapRenderActive()) {
        syncVrOverlayPanelNow({ forceMiniMap: true });
      }
      scheduleVrPreviewRefresh();
    }),
  );

  trackUnlisten(
    listenVrOverlayConfigChanged((nextConfig) => {
      if (disposed) return;
      const normalized = normalizeVrOverlayConfig(nextConfig);
      vrOverlayState.config = normalized;
      saveVrConfig(normalized);
      syncVrOverlayPanelNow({ forceMiniMap: true });
      scheduleVrPreviewRefresh();
    }),
  );

  trackUnlisten(
    listenVrOverlayError((message) => {
      if (disposed) return;
      vrOverlayState.errorMessage = message;
    }),
  );

  syncVrOverlayPanelNow({ forceMiniMap: false });

  return () => {
    disposed = true;
    for (const unlisten of unlisteners) {
      unlisten();
    }
    clearPendingTimers();
    clearMiniMapCanvasCache();
  };
}

/** 設定画面のプレビュー表示中フラグを更新し、非表示時は予約タイマーを停止する */
export function setVrPreviewVisible(visible: boolean): void {
  if (!IS_TAURI) return;
  vrOverlayState.previewVisible = visible;
  if (visible) {
    syncVrOverlayPanelNow({ forceMiniMap: true });
    void refreshVrOverlayPreview({ force: true });
    return;
  }
  if (previewTimer !== null) {
    clearTimeout(previewTimer);
    previewTimer = null;
  }
}

/**
 * 現在のナビ状態とミニマップ Raw RGBA を Rust 側 VR パネルへ差分同期する
 *
 * プレビュー非表示かつ VR パネル非可視時はミニマップ描画を完全スキップ（0 Hz）し、
 * 可視・移動中も最小 450ms 間隔（最大約 2.2 Hz）および静止ヒステリシスで制御する。
 */
export function syncVrOverlayPanelNow(
  options: { readonly forceMiniMap?: boolean } = {},
): void {
  if (!IS_TAURI) return;

  if (!isMiniMapRenderActive()) {
    if (miniMapThrottleTimer !== null) {
      clearTimeout(miniMapThrottleTimer);
      miniMapThrottleTimer = null;
    }
    flushPanelSync(false, false);
    return;
  }

  const now = performance.now();
  const elapsed = now - lastMiniMapSyncAtMs;
  if (options.forceMiniMap || elapsed >= VR_MINIMAP_SYNC_INTERVAL_MS) {
    if (miniMapThrottleTimer !== null) {
      clearTimeout(miniMapThrottleTimer);
      miniMapThrottleTimer = null;
    }
    flushPanelSync(true, Boolean(options.forceMiniMap));
    return;
  }

  if (miniMapThrottleTimer === null) {
    const waitMs = Math.max(0, VR_MINIMAP_SYNC_INTERVAL_MS - elapsed);
    miniMapThrottleTimer = setTimeout(() => {
      miniMapThrottleTimer = null;
      if (!isMiniMapRenderActive()) return;
      flushPanelSync(true, false);
    }, waitMs);
  }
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
      syncVrOverlayPanelNow({ forceMiniMap: true });
    } else {
      vrOverlayState.status = await stopVrOverlay();
    }
    await refreshVrOverlayPreview({ force: true });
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
  await applyVrConfigPatch({ placement }, true);
}

/** 手装着プリセットを切り替えて保存・反映する */
export async function selectVrOverlayMountPreset(
  mountPreset: MountPreset,
): Promise<void> {
  await applyVrConfigPatch({ mountPreset }, false);
}

/** 視界固定時の配置プリセットを切り替えて保存・反映する */
export async function selectVrOverlayHeadLockedPreset(
  optionId: VrHeadLockedPlacementOptionId,
): Promise<void> {
  const option = VR_HEAD_LOCKED_PLACEMENT_OPTIONS.find(
    (item) => item.id === optionId,
  );
  if (!option) return;
  const current = $state.snapshot(vrOverlayState.config) as VrOverlayConfig;
  await applyVrConfigPatch(
    {
      headLocked: {
        ...current.headLocked,
        side: option.side,
        infoPosition: option.infoPosition,
      },
    },
    false,
  );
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

/**
 * VR パネルのライブ PNG プレビュー画像を更新する
 *
 * プレビュー非表示時は即時リターン（0 Hz）し、自動更新時は最大 1 Hz（1000ms）に制限する。
 */
export async function refreshVrOverlayPreview(
  options: { readonly force?: boolean } = {},
): Promise<void> {
  if (!IS_TAURI || !vrOverlayState.previewVisible) return;
  const elapsedMs = performance.now() - lastPreviewRefreshAtMs;
  if (
    !shouldExecuteVrPreviewRefresh({
      previewVisible: vrOverlayState.previewVisible,
      isRenderingPreview: vrOverlayState.isRenderingPreview,
      force: Boolean(options.force),
      elapsedMs,
    })
  ) {
    if (!vrOverlayState.isRenderingPreview && !options.force) {
      scheduleVrPreviewRefresh();
    }
    return;
  }

  vrOverlayState.isRenderingPreview = true;
  lastPreviewRefreshAtMs = performance.now();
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

async function applyVrConfigPatch(
  patch: Partial<VrOverlayConfig>,
  rerenderMiniMap: boolean,
): Promise<void> {
  if (!IS_TAURI || vrOverlayState.isBusy) return;
  vrOverlayState.isBusy = true;
  vrOverlayState.errorMessage = "";
  try {
    const nextConfig = normalizeVrOverlayConfig({
      ...($state.snapshot(vrOverlayState.config) as VrOverlayConfig),
      ...patch,
    });
    vrOverlayState.config = nextConfig;
    saveVrConfig(nextConfig);
    vrOverlayState.status = await updateVrOverlayConfig(nextConfig);
    if (rerenderMiniMap) {
      syncVrOverlayPanelNow({ forceMiniMap: true });
    }
    await refreshVrOverlayPreview({ force: true });
  } catch (err) {
    vrOverlayState.errorMessage =
      err instanceof Error ? err.message : String(err);
  } finally {
    vrOverlayState.isBusy = false;
  }
}

function isMiniMapRenderActive(): boolean {
  return shouldRenderVrMiniMapForState({
    previewVisible: vrOverlayState.previewVisible,
    status: vrOverlayState.status,
    placement: vrOverlayState.config.placement,
  });
}

function enqueueVrIpc(task: () => Promise<void>): void {
  vrIpcQueue = vrIpcQueue.then(task, task);
}

function flushPanelSync(includeMiniMap: boolean, forceMiniMap: boolean): void {
  const placement = vrOverlayState.config.placement;
  const rawMiniMapPayload =
    includeMiniMap && isMiniMapRenderActive()
      ? renderMiniMapRawIfNeeded(placement, forceMiniMap)
      : null;

  const panel = buildNavigatorVrPanelState({
    routePlan: navState.routePlan,
    routeProgress: navState.routeProgress,
    destinationLabel: getActiveDestinationLabel(),
    travelMode: navState.travelMode,
    orientationMode: navState.orientationMode,
    currentPosition: navState.currentPosition,
    oscListening: desktopState.oscListening,
    canReroute: Boolean(navState.routeGoalId),
    mapPngBase64: null,
  });

  const serialized = JSON.stringify(panel);
  const panelChanged = serialized !== lastSyncedPanelJson;
  if (!rawMiniMapPayload && !panelChanged) return;
  if (panelChanged) {
    lastSyncedPanelJson = serialized;
  }

  enqueueVrIpc(async () => {
    if (rawMiniMapPayload) {
      try {
        await updateVrOverlayMiniMapRaw(rawMiniMapPayload);
      } catch (err) {
        lastMiniMapSnapshot = null;
        vrOverlayState.errorMessage =
          err instanceof Error ? err.message : String(err);
      }
    }
    if (panelChanged) {
      try {
        await syncVrOverlayPanel(panel);
      } catch {
        lastSyncedPanelJson = "";
      }
    }
    if (vrOverlayState.previewVisible) {
      scheduleVrPreviewRefresh();
    }
  });
}

function renderMiniMapRawIfNeeded(
  placement: PanelPlacement,
  forceMiniMap: boolean,
): Uint8Array | null {
  // `$state.raw` の生参照を直接読み取り、キャッシュ比較前のディープクローンを排除する
  const layers = navState.layers;
  if (layers.length === 0) {
    lastMiniMapSnapshot = null;
    return null;
  }

  const transform = navState.coordinateTransform;
  const routePlan = navState.routePlan;
  const routeProgress = navState.routeProgress;
  const currentPosition = navState.currentPosition;
  const size = resolveVrMiniMapSize(
    placement,
    vrOverlayState.status.peers.length,
  );
  const orientationMode = navState.orientationMode;
  const nextSnapshot = createVrMiniMapRenderSnapshot({
    placement,
    orientationMode,
    size,
    layers,
    transform,
    routePlan,
    routeProgress,
    currentPosition,
    mapCenter: navState.mapCenter,
  });

  if (
    !forceMiniMap &&
    !shouldRerenderVrMiniMap(lastMiniMapSnapshot, nextSnapshot)
  ) {
    return null;
  }

  const centerWorld = currentPosition
    ? { x: currentPosition.x, y: currentPosition.y, z: currentPosition.z }
    : geoToWorld(navState.mapCenter, transform);
  const speedBucket = bucketMiniMapSpeedMps(currentPosition?.speedMps);

  const viewport = computeAutoZoomMiniMapViewport({
    position: {
      x: centerWorld.x,
      y: centerWorld.y,
      z: centerWorld.z,
      ...(currentPosition?.yawDeg !== undefined
        ? { yawDeg: currentPosition.yawDeg }
        : {}),
      speedMps: speedBucket,
    },
    widthPx: size.widthPx,
    heightPx: size.heightPx,
    coordinateTransform: transform,
    routePlan,
    routeProgress,
    roadGraph: getNavigatorRoadGraph(),
    previousZoom: lastMiniMapZoom,
    headingUp: orientationMode === "heading-up",
  });
  lastMiniMapZoom = viewport.zoom;

  const rgbaResult = renderNavigationMiniMapRgba({
    viewport,
    layers,
    background: { kind: "none" },
    routePlan,
    position: currentPosition,
    coordinateTransform: transform,
  });
  if (!rgbaResult) return null;

  const packed = packMiniMapRawFrame(rgbaResult);
  lastMiniMapSnapshot = nextSnapshot;
  lastMiniMapSyncAtMs = performance.now();
  return packed;
}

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

function scheduleVrPreviewRefresh(): void {
  if (!IS_TAURI || !vrOverlayState.previewVisible) return;
  if (previewTimer !== null) return;
  const elapsed = performance.now() - lastPreviewRefreshAtMs;
  const waitMs = Math.max(0, VR_PREVIEW_REFRESH_INTERVAL_MS - elapsed);
  previewTimer = setTimeout(() => {
    previewTimer = null;
    if (!vrOverlayState.previewVisible) return;
    void refreshVrOverlayPreview();
  }, waitMs);
}

function clearPendingTimers(): void {
  if (miniMapThrottleTimer !== null) {
    clearTimeout(miniMapThrottleTimer);
    miniMapThrottleTimer = null;
  }
  if (previewTimer !== null) {
    clearTimeout(previewTimer);
    previewTimer = null;
  }
}
