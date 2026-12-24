/** Tauri デスクトップ専用：SteamVR オーバーレイ状態管理・最新 1 件合流同期・設定ロールバック */

import { geoToWorld } from "@ankred/toolkit-machirun/geo";
import {
  bucketMiniMapSpeedMps,
  clearMiniMapCanvasCache,
  computeAutoZoomMiniMapViewport,
  createMiniMapStreamer,
  renderNavigationMiniMapRgba,
  resolveVrMiniMapSize,
  shouldExecuteVrPreviewRefresh,
  VR_MINIMAP_SYNC_INTERVAL_MS,
  VR_PREVIEW_REFRESH_INTERVAL_MS,
  VrMiniMapSyncScheduler,
} from "@ankred/toolkit-machirun/vr-minimap";
import {
  IS_TAURI,
  IS_TAURI_BUILD,
  readStorageString,
  writeStorageString,
} from "../core/platform.ts";
import {
  buildNavigatorVrPanelState,
  defaultVrOverlayConfig,
  defaultVrOverlayStatus,
  getVrOverlayStatus,
  listenVrOverlayConfigChanged,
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
  NavigatorVrPanelState,
  PanelPlacement,
  VrHeadLockedPlacementOptionId,
  VrOverlayConfig,
  VrOverlayStatus,
} from "../core/vrOverlay.ts";
import { desktopState } from "./desktopState.svelte.ts";
import { mapStore } from "./mapStore.svelte.ts";
import { routeStore } from "./routeStore.svelte.ts";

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

const miniMapScheduler = new VrMiniMapSyncScheduler(
  VR_MINIMAP_SYNC_INTERVAL_MS,
);

let lastSyncedPanelJson = "";
let lastMiniMapZoom: number | undefined = undefined;
let lastPreviewRefreshAtMs = 0;
let previewTimer: ReturnType<typeof setTimeout> | null = null;
let pendingConfigPatch: {
  patch: Partial<VrOverlayConfig>;
  rerenderMiniMap: boolean;
} | null = null;

// 無制限キューを避け、送信中の新フレーム・パネル更新は常に最新 1 件のみへ合流する
const miniMapStreamer = createMiniMapStreamer<Uint8Array>({
  minIntervalMs: 0,
  send: async (payload) => {
    try {
      await updateVrOverlayMiniMapRaw(payload);
      if (vrOverlayState.previewVisible) scheduleVrPreviewRefresh();
    } catch (err) {
      miniMapScheduler.reset();
      vrOverlayState.errorMessage =
        err instanceof Error ? err.message : String(err);
    }
  },
});

const panelStreamer = createMiniMapStreamer<NavigatorVrPanelState>({
  minIntervalMs: 0,
  send: async (panel) => {
    try {
      await syncVrOverlayPanel(panel);
      if (vrOverlayState.previewVisible) scheduleVrPreviewRefresh();
    } catch {
      lastSyncedPanelJson = "";
    }
  },
});

/**
 * Tauri 起動時に VR オーバーレイ状態購読および Store 連動 `$effect.root` を開始する
 */
export function initializeVrOverlay(): () => void {
  if (!IS_TAURI_BUILD || !IS_TAURI) return () => {};

  let disposed = false;
  const unlisteners: Array<() => void> = [];

  const trackUnlisten = (promise: Promise<() => void>): void => {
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
      if (disposed) return;
      const wasVisible = isMiniMapRenderActive();
      vrOverlayState.status = status;
      if (!wasVisible && isMiniMapRenderActive()) {
        syncVrOverlayPanelNow({ forceMiniMap: true });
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

  const stopReactiveSync = $effect.root(() => {
    $effect(() => {
      // 全関連 Store を直接読み取って追跡漏れ（routeStore.endpoints 等）を防ぐ
      void mapStore.layers;
      void mapStore.center;
      void mapStore.coordinateTransform;
      void mapStore.orientationMode;
      void routeStore.endpoints;
      void routeStore.plan;
      void routeStore.progress;
      void routeStore.goalId;
      void routeStore.destinationLabel;
      void routeStore.travelMode;
      void routeStore.currentPosition;
      void desktopState.oscListening;
      void vrOverlayState.config.placement;
      void vrOverlayState.status.running;
      void vrOverlayState.status.steamvrConnected;
      void vrOverlayState.status.visible;
      void vrOverlayState.status.isActivePeer;
      void vrOverlayState.status.peers.length;
      void vrOverlayState.previewVisible;
      syncVrOverlayPanelNow();
    });
  });

  return () => {
    disposed = true;
    stopReactiveSync();
    for (const unlisten of unlisteners) {
      unlisten();
    }
    miniMapStreamer.clear();
    panelStreamer.clear();
    miniMapScheduler.reset();
    clearPreviewTimer();
    clearMiniMapCanvasCache();
  };
}

/** 設定画面のプレビュー表示中フラグを更新し、非表示時は予約タイマーを停止する */
export function setVrPreviewVisible(visible: boolean): void {
  if (!IS_TAURI_BUILD || !IS_TAURI) return;
  vrOverlayState.previewVisible = visible;
  if (visible) {
    syncVrOverlayPanelNow({ forceMiniMap: true });
    void refreshVrOverlayPreview({ force: true });
    return;
  }
  clearPreviewTimer();
}

/** 現在のナビ状態とミニマップ Raw RGBA を最新 1 件合流ストリーマ経由で同期する */
export function syncVrOverlayPanelNow(
  options: { readonly forceMiniMap?: boolean } = {},
): void {
  if (!IS_TAURI_BUILD || !IS_TAURI) return;

  const placement = vrOverlayState.config.placement;
  const active = isMiniMapRenderActive();
  const rawPayload = active
    ? renderMiniMapRawIfNeeded(placement, options.forceMiniMap === true)
    : null;

  const panel = buildNavigatorVrPanelState({
    routePlan: routeStore.plan,
    routeProgress: routeStore.progress,
    destinationLabel: routeStore.destinationLabel,
    travelMode: routeStore.travelMode,
    orientationMode: mapStore.orientationMode,
    currentPosition: routeStore.currentPosition,
    oscListening: desktopState.oscListening,
    canReroute: Boolean(routeStore.goalId),
  });

  const serialized = JSON.stringify(panel);
  const panelChanged = serialized !== lastSyncedPanelJson;
  if (rawPayload) {
    miniMapStreamer.enqueue(rawPayload);
  }
  if (panelChanged) {
    lastSyncedPanelJson = serialized;
    panelStreamer.enqueue(panel);
  }
}

/** VR オーバーレイの開始／停止を切り替える */
export async function toggleVrOverlayRunning(): Promise<void> {
  if (!IS_TAURI_BUILD || !IS_TAURI || vrOverlayState.isBusy) return;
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
    flushPendingConfigPatch();
  }
}

/** 設定パッチを単一経路で保存・反映する（処理中の操作は捨てずにマージ保留） */
export async function patchVrOverlayConfig(
  patch: Partial<VrOverlayConfig>,
  rerenderMiniMap: boolean = false,
): Promise<void> {
  if (!IS_TAURI_BUILD || !IS_TAURI) return;
  if (vrOverlayState.isBusy) {
    pendingConfigPatch = {
      patch: {
        ...(pendingConfigPatch?.patch ?? {}),
        ...patch,
        ...(patch.headLocked || pendingConfigPatch?.patch.headLocked
          ? {
              headLocked: {
                ...vrOverlayState.config.headLocked,
                ...(pendingConfigPatch?.patch.headLocked ?? {}),
                ...(patch.headLocked ?? {}),
              },
            }
          : {}),
      },
      rerenderMiniMap:
        (pendingConfigPatch?.rerenderMiniMap ?? false) || rerenderMiniMap,
    };
    return;
  }

  const previousConfig = normalizeVrOverlayConfig(
    $state.snapshot(vrOverlayState.config) as VrOverlayConfig,
  );
  const nextConfig = normalizeVrOverlayConfig({
    ...previousConfig,
    ...patch,
  });

  vrOverlayState.isBusy = true;
  vrOverlayState.errorMessage = "";
  vrOverlayState.config = nextConfig;
  saveVrConfig(nextConfig);
  try {
    vrOverlayState.status = await updateVrOverlayConfig(nextConfig);
    if (rerenderMiniMap) {
      syncVrOverlayPanelNow({ forceMiniMap: true });
    }
    await refreshVrOverlayPreview({ force: true });
  } catch (err) {
    // IPC 失敗時は直前の確定設定へロールバックする
    vrOverlayState.config = previousConfig;
    saveVrConfig(previousConfig);
    vrOverlayState.errorMessage =
      err instanceof Error ? err.message : String(err);
  } finally {
    vrOverlayState.isBusy = false;
    flushPendingConfigPatch();
  }
}

/** 視界固定プリセットを選択する */
export async function selectVrOverlayHeadLockedPreset(
  optionId: VrHeadLockedPlacementOptionId,
): Promise<void> {
  const option = VR_HEAD_LOCKED_PLACEMENT_OPTIONS.find(
    (item) => item.id === optionId,
  );
  if (!option) return;
  await patchVrOverlayConfig(
    {
      headLocked: {
        ...($state.snapshot(vrOverlayState.config) as VrOverlayConfig)
          .headLocked,
        side: option.side,
        infoPosition: option.infoPosition,
      },
    },
    false,
  );
}

/** パネル配置方式を切り替える */
export function selectVrOverlayPlacement(
  placement: PanelPlacement,
): Promise<void> {
  return patchVrOverlayConfig({ placement }, true);
}

/** 手装着プリセットを切り替える */
export function selectVrOverlayMountPreset(
  mountPreset: MountPreset,
): Promise<void> {
  return patchVrOverlayConfig({ mountPreset }, false);
}

/** 同一手の別対応アプリへ表示タブを切り替える */
export async function switchVrPeerApp(targetAppId: string): Promise<void> {
  if (!IS_TAURI_BUILD || !IS_TAURI) return;
  try {
    await switchVrOverlayPeer(targetAppId);
  } catch (err) {
    vrOverlayState.errorMessage =
      err instanceof Error ? err.message : String(err);
  }
}

/** VR パネルのライブ PNG プレビュー画像を更新する（表示時最大 1 Hz） */
export async function refreshVrOverlayPreview(
  options: { readonly force?: boolean } = {},
): Promise<void> {
  if (!IS_TAURI_BUILD || !IS_TAURI || !vrOverlayState.previewVisible) return;
  const elapsedMs = performance.now() - lastPreviewRefreshAtMs;
  if (
    !shouldExecuteVrPreviewRefresh({
      previewVisible: vrOverlayState.previewVisible,
      isRenderingPreview: vrOverlayState.isRenderingPreview,
      force: options.force === true,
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

function flushPendingConfigPatch(): void {
  if (!pendingConfigPatch || vrOverlayState.isBusy) return;
  const next = pendingConfigPatch;
  pendingConfigPatch = null;
  void patchVrOverlayConfig(next.patch, next.rerenderMiniMap);
}

function isMiniMapRenderActive(): boolean {
  return miniMapScheduler.shouldRender({
    previewVisible: vrOverlayState.previewVisible,
    status: vrOverlayState.status,
    placement: vrOverlayState.config.placement,
  });
}

function renderMiniMapRawIfNeeded(
  placement: PanelPlacement,
  forceMiniMap: boolean,
): Uint8Array | null {
  const layers = mapStore.layers;
  if (layers.length === 0) {
    miniMapScheduler.reset();
    return null;
  }

  const transform = mapStore.coordinateTransform;
  const routePlan = routeStore.plan;
  const routeProgress = routeStore.progress;
  const currentPosition = routeStore.currentPosition;
  const size = resolveVrMiniMapSize(
    placement,
    vrOverlayState.status.peers.length,
  );
  const orientationMode = mapStore.orientationMode;

  return miniMapScheduler.renderPackedFrameIfNeeded(
    {
      placement,
      orientationMode,
      size,
      layers,
      transform,
      routePlan,
      routeProgress,
      currentPosition,
      mapCenter: mapStore.center,
    },
    () => {
      const centerWorld = currentPosition
        ? { x: currentPosition.x, y: currentPosition.y, z: currentPosition.z }
        : geoToWorld(mapStore.center, transform);
      const viewport = computeAutoZoomMiniMapViewport({
        position: {
          x: centerWorld.x,
          y: centerWorld.y,
          z: centerWorld.z,
          ...(currentPosition?.yawDeg !== undefined
            ? { yawDeg: currentPosition.yawDeg }
            : {}),
          speedMps: bucketMiniMapSpeedMps(currentPosition?.speedMps),
        },
        widthPx: size.widthPx,
        heightPx: size.heightPx,
        coordinateTransform: transform,
        routePlan,
        routeProgress,
        roadGraph: mapStore.roadGraph,
        previousZoom: lastMiniMapZoom,
        headingUp: orientationMode === "heading-up",
      });
      lastMiniMapZoom = viewport.zoom;
      return renderNavigationMiniMapRgba({
        viewport,
        layers,
        background: { kind: "none" },
        routePlan,
        position: currentPosition,
        coordinateTransform: transform,
      });
    },
    { force: forceMiniMap, nowMs: performance.now() },
  );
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
  if (!IS_TAURI_BUILD || !IS_TAURI || !vrOverlayState.previewVisible) return;
  if (previewTimer !== null) return;
  const elapsed = performance.now() - lastPreviewRefreshAtMs;
  const waitMs = Math.max(0, VR_PREVIEW_REFRESH_INTERVAL_MS - elapsed);
  previewTimer = setTimeout(() => {
    previewTimer = null;
    if (!vrOverlayState.previewVisible) return;
    void refreshVrOverlayPreview();
  }, waitMs);
}

function clearPreviewTimer(): void {
  if (previewTimer !== null) {
    clearTimeout(previewTimer);
    previewTimer = null;
  }
}
