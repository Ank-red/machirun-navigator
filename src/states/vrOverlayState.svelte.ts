/** Tauri デスクトップ専用：SteamVR オーバーレイ状態管理・設定保存・ミニマップ描画同期 */

import { geoToWorld } from "@ankred/toolkit-machirun/geo";
import {
  clearMiniMapCanvasCache,
  computeAutoZoomMiniMapViewport,
  renderNavigationMiniMapPngBase64,
} from "@ankred/toolkit-machirun/vr-minimap";
import type { UnlistenFn } from "@tauri-apps/api/event";
import type {
  MapLayerSource,
  PositionSnapshot,
  RoutePlan,
  RouteProgress,
  WorldCoordinateTransform,
} from "@ankred/toolkit-machirun";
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
  listenVrOverlayConfigChanged,
  listenVrOverlayError,
  listenVrOverlayStatus,
  normalizeVrOverlayConfig,
  renderVrOverlayPreview,
  resolveVrMiniMapSize,
  startVrOverlay,
  stopVrOverlay,
  switchVrOverlayPeer,
  syncVrOverlayPanel,
  updateVrOverlayConfig,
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
const MINIMAP_SYNC_INTERVAL_MS = 250;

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
let lastRenderedMapKey = "";
let lastRenderedMapBase64: string | null = null;
let lastMiniMapZoom: number | undefined = undefined;
let lastMiniMapSyncAtMs = 0;
let miniMapThrottleTimer: ReturnType<typeof setTimeout> | null = null;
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

  syncVrOverlayPanelNow({ forceMiniMap: true });
  void refreshVrOverlayPreview();

  return () => {
    disposed = true;
    for (const unlisten of unlisteners) {
      unlisten();
    }
    if (miniMapThrottleTimer !== null) {
      clearTimeout(miniMapThrottleTimer);
      miniMapThrottleTimer = null;
    }
    if (previewTimer !== null) {
      clearTimeout(previewTimer);
      previewTimer = null;
    }
    clearMiniMapCanvasCache();
  };
}

/** 設定画面のプレビュー表示中フラグを更新し、表示時は即座にミニマップを描画・同期する */
export function setVrPreviewVisible(visible: boolean): void {
  if (!IS_TAURI) return;
  vrOverlayState.previewVisible = visible;
  if (visible) {
    syncVrOverlayPanelNow({ forceMiniMap: true });
  }
}

/**
 * 現在のナビ状態とミニマップ画像を Rust 側 VR パネルへ差分同期する
 *
 * 連続更新時は最大 4Hz（250ms 間隔）にスロットルし、`placement` 切替時などは
 * `forceMiniMap: true` で目標サイズへ即再描画する。
 */
export function syncVrOverlayPanelNow(
  options: { readonly forceMiniMap?: boolean } = {},
): void {
  if (!IS_TAURI) return;
  const shouldRenderMiniMap =
    vrOverlayState.status.running || vrOverlayState.previewVisible;

  if (!shouldRenderMiniMap) {
    flushPanelSync(false);
    return;
  }

  const now = performance.now();
  const elapsed = now - lastMiniMapSyncAtMs;
  if (options.forceMiniMap || elapsed >= MINIMAP_SYNC_INTERVAL_MS) {
    if (miniMapThrottleTimer !== null) {
      clearTimeout(miniMapThrottleTimer);
      miniMapThrottleTimer = null;
    }
    lastMiniMapSyncAtMs = now;
    flushPanelSync(true);
    return;
  }

  if (miniMapThrottleTimer === null) {
    const waitMs = Math.max(0, MINIMAP_SYNC_INTERVAL_MS - elapsed);
    miniMapThrottleTimer = setTimeout(() => {
      miniMapThrottleTimer = null;
      lastMiniMapSyncAtMs = performance.now();
      flushPanelSync(true);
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
    await refreshVrOverlayPreview();
  } catch (err) {
    vrOverlayState.errorMessage =
      err instanceof Error ? err.message : String(err);
  } finally {
    vrOverlayState.isBusy = false;
  }
}

function flushPanelSync(includeMiniMap: boolean): void {
  const placement = vrOverlayState.config.placement;
  const mapPngBase64 = includeMiniMap ? renderMiniMapIfNeeded(placement) : null;

  const panel = buildNavigatorVrPanelState({
    routePlan: navState.routePlan,
    routeProgress: navState.routeProgress,
    destinationLabel: getActiveDestinationLabel(),
    travelMode: navState.travelMode,
    orientationMode: navState.orientationMode,
    currentPosition: navState.currentPosition,
    oscListening: desktopState.oscListening,
    canReroute: Boolean(navState.routeGoalId),
    mapPngBase64,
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

function renderMiniMapIfNeeded(placement: PanelPlacement): string | null {
  if (navState.layers.length === 0) {
    lastRenderedMapKey = "";
    lastRenderedMapBase64 = null;
    return null;
  }

  const layers = $state.snapshot(navState.layers) as MapLayerSource[];
  const transform = $state.snapshot(
    navState.coordinateTransform,
  ) as WorldCoordinateTransform;
  const routePlan = navState.routePlan
    ? ($state.snapshot(navState.routePlan) as RoutePlan)
    : null;
  const routeProgress = navState.routeProgress
    ? ($state.snapshot(navState.routeProgress) as RouteProgress)
    : null;
  const currentPosition = navState.currentPosition
    ? ($state.snapshot(navState.currentPosition) as PositionSnapshot)
    : null;

  const size = resolveVrMiniMapSize(placement);
  const mapKey = buildMiniMapRenderKey({
    placement,
    size,
    layers,
    transform,
    routePlan,
    routeProgress,
    currentPosition,
    mapCenter: navState.mapCenter,
  });

  if (mapKey === lastRenderedMapKey && lastRenderedMapBase64 !== null) {
    return lastRenderedMapBase64;
  }

  const centerWorld = currentPosition
    ? { x: currentPosition.x, y: currentPosition.y, z: currentPosition.z }
    : geoToWorld(navState.mapCenter, transform);

  const viewport = computeAutoZoomMiniMapViewport({
    position: {
      x: centerWorld.x,
      y: centerWorld.y,
      z: centerWorld.z,
      ...(currentPosition?.yawDeg !== undefined
        ? { yawDeg: currentPosition.yawDeg }
        : {}),
      ...(currentPosition?.speedMps !== undefined
        ? { speedMps: currentPosition.speedMps }
        : {}),
    },
    widthPx: size.widthPx,
    heightPx: size.heightPx,
    coordinateTransform: transform,
    routePlan,
    routeProgress,
    roadGraph: getNavigatorRoadGraph(),
    previousZoom: lastMiniMapZoom,
    headingUp: true,
  });
  lastMiniMapZoom = viewport.zoom;

  const pngBase64 = renderNavigationMiniMapPngBase64({
    viewport,
    layers,
    background: { kind: "none" },
    routePlan,
    position: currentPosition,
    coordinateTransform: transform,
  });

  lastRenderedMapKey = mapKey;
  lastRenderedMapBase64 = pngBase64;
  return pngBase64;
}

function buildMiniMapRenderKey(input: {
  readonly placement: PanelPlacement;
  readonly size: { readonly widthPx: number; readonly heightPx: number };
  readonly layers: readonly MapLayerSource[];
  readonly transform: WorldCoordinateTransform;
  readonly routePlan: RoutePlan | null;
  readonly routeProgress: RouteProgress | null;
  readonly currentPosition: PositionSnapshot | null;
  readonly mapCenter: { readonly lon: number; readonly lat: number };
}): string {
  const layerSig = input.layers
    .map(
      (layer) =>
        `${layer.entry.id}:${layer.visible ? 1 : 0}:${layer.collection.features.length}`,
    )
    .join(",");
  const posSig = input.currentPosition
    ? `p:${input.currentPosition.x.toFixed(1)},${input.currentPosition.z.toFixed(1)},${Math.round(input.currentPosition.yawDeg ?? 0)},${Math.round(input.currentPosition.speedMps * 10)}`
    : `c:${input.mapCenter.lon.toFixed(5)},${input.mapCenter.lat.toFixed(5)}`;
  const routeSig = input.routePlan
    ? `r:${input.routePlan.edgeIds.join(".")}:${Math.round(input.routePlan.totalDistanceM)}:${input.routeProgress?.nextStepIndex ?? -1}:${Math.round(input.routeProgress?.remainingDistanceM ?? -1)}`
    : "r:none";
  const transformSig = `${input.transform.originLon.toFixed(5)},${input.transform.originLat.toFixed(5)}`;
  return `${input.placement}|${input.size.widthPx}x${input.size.heightPx}|${posSig}|${routeSig}|${layerSig}|${transformSig}`;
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
  if (!IS_TAURI) return;
  if (previewTimer !== null) {
    clearTimeout(previewTimer);
  }
  previewTimer = setTimeout(() => {
    previewTimer = null;
    void refreshVrOverlayPreview();
  }, 240);
}
