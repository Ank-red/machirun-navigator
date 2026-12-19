<!-- Canvas マップ描画・パン/ズーム操作・地物ヒットテスト・サイドパネル統合ビュー -->
<script lang="ts">
  import { onMount } from "svelte";
  import {
    computeLayersBounds,
    fitBoundsToCamera,
    hitTestFeatures,
    type MapCamera,
    panCameraBy,
    projectToScreen,
    zoomCameraAt,
  } from "../core/geoProjection.ts";
  import type { MapFeature } from "../core/types.ts";
  import {
    navState,
    requestFitToLayers,
  } from "../states/navigatorState.svelte.ts";
  import MapDetailCard from "./MapDetailCard.svelte";
  import MapLayerPanel from "./MapLayerPanel.svelte";

  let canvasEl: HTMLCanvasElement | undefined = $state();
  let stageEl: HTMLElement | undefined = $state();
  let viewWidth = $state(800);
  let viewHeight = $state(560);
  let panelOpen = $state(true);

  let camera: MapCamera = $state({
    centerLon: 135.99,
    centerLat: 36.0,
    pixelsPerLonDeg: 18000,
  });

  let dragging = false;
  let movedDistance = 0;
  let lastPointer = { x: 0, y: 0 };
  let overlayImage: HTMLImageElement | null = null;
  let loadedOverlayUrl = "";

  function syncOverlayImage(): void {
    const cfg = navState.tileConfig;
    if (!cfg || cfg.kind !== "image") {
      overlayImage = null;
      loadedOverlayUrl = "";
      return;
    }
    if (cfg.url === loadedOverlayUrl) return;
    loadedOverlayUrl = cfg.url;
    const img = new Image();
    img.onload = () => {
      overlayImage = img;
      draw();
    };
    img.src = cfg.url;
  }

  function fitAll(): void {
    const visibleLayers = navState.layers.filter((l) => l.visible);
    const target = visibleLayers.length > 0 ? visibleLayers : navState.layers;
    const bounds = computeLayersBounds(target);
    camera = fitBoundsToCamera(bounds, viewWidth, viewHeight, 44);
  }

  function drawGrid(ctx: CanvasRenderingContext2D, isDark: boolean): void {
    const step =
      camera.pixelsPerLonDeg > 80000
        ? 0.001
        : camera.pixelsPerLonDeg > 25000
          ? 0.005
          : 0.01;

    ctx.save();
    ctx.strokeStyle = isDark
      ? "rgba(255, 255, 255, 0.08)"
      : "rgba(0, 0, 0, 0.08)";
    ctx.fillStyle = isDark
      ? "rgba(255, 255, 255, 0.45)"
      : "rgba(0, 0, 0, 0.45)";
    ctx.lineWidth = 1;
    ctx.font = "11px monospace";

    const halfLon = viewWidth / 2 / camera.pixelsPerLonDeg;
    const cosLat = Math.max(0.1, Math.cos((camera.centerLat * Math.PI) / 180));
    const halfLat = (viewHeight / 2 / camera.pixelsPerLonDeg) * cosLat;

    const startLon = Math.floor((camera.centerLon - halfLon) / step) * step;
    const endLon = camera.centerLon + halfLon;
    for (let lon = startLon; lon <= endLon; lon += step) {
      const p = projectToScreen(
        [lon, camera.centerLat],
        camera,
        viewWidth,
        viewHeight,
      );
      ctx.beginPath();
      ctx.moveTo(p.x, 0);
      ctx.lineTo(p.x, viewHeight);
      ctx.stroke();
      ctx.fillText(lon.toFixed(3), p.x + 4, viewHeight - 8);
    }

    const startLat = Math.floor((camera.centerLat - halfLat) / step) * step;
    const endLat = camera.centerLat + halfLat;
    for (let lat = startLat; lat <= endLat; lat += step) {
      const p = projectToScreen(
        [camera.centerLon, lat],
        camera,
        viewWidth,
        viewHeight,
      );
      ctx.beginPath();
      ctx.moveTo(0, p.y);
      ctx.lineTo(viewWidth, p.y);
      ctx.stroke();
      ctx.fillText(lat.toFixed(3), 6, p.y - 4);
    }
    ctx.restore();
  }

  function drawFeature(
    ctx: CanvasRenderingContext2D,
    feature: MapFeature,
    color: string,
    isSelected: boolean,
    isDark: boolean,
  ): void {
    const g = feature.geometry;
    if (g.type === "LineString" || g.type === "MultiLineString") {
      const lines = g.type === "LineString" ? [g.coordinates] : g.coordinates;
      ctx.save();
      ctx.strokeStyle = isSelected ? "#ffeb3b" : color;
      ctx.lineWidth = isSelected ? 6 : 3.2;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      for (const line of lines) {
        if (line.length < 2) continue;
        ctx.beginPath();
        const first = projectToScreen(line[0]!, camera, viewWidth, viewHeight);
        ctx.moveTo(first.x, first.y);
        for (let i = 1; i < line.length; i += 1) {
          const pt = projectToScreen(line[i]!, camera, viewWidth, viewHeight);
          ctx.lineTo(pt.x, pt.y);
        }
        ctx.stroke();
      }
      ctx.restore();
    } else if (g.type === "Polygon") {
      ctx.save();
      ctx.fillStyle = `${color}33`;
      ctx.strokeStyle = isSelected ? "#ffeb3b" : color;
      ctx.lineWidth = isSelected ? 3 : 1.8;
      for (const ring of g.coordinates) {
        if (ring.length < 3) continue;
        ctx.beginPath();
        const first = projectToScreen(ring[0]!, camera, viewWidth, viewHeight);
        ctx.moveTo(first.x, first.y);
        for (let i = 1; i < ring.length; i += 1) {
          const pt = projectToScreen(ring[i]!, camera, viewWidth, viewHeight);
          ctx.lineTo(pt.x, pt.y);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    } else {
      const pt = projectToScreen(g.coordinates, camera, viewWidth, viewHeight);
      if (
        pt.x < -30 ||
        pt.x > viewWidth + 30 ||
        pt.y < -30 ||
        pt.y > viewHeight + 30
      ) {
        return;
      }
      ctx.save();
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, isSelected ? 8 : 5.5, 0, Math.PI * 2);
      ctx.fillStyle = isSelected ? "#ffeb3b" : color;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = isDark ? "#121316" : "#ffffff";
      ctx.stroke();

      if (isSelected || camera.pixelsPerLonDeg > 32000) {
        ctx.font = isSelected ? "bold 12px sans-serif" : "11px sans-serif";
        ctx.fillStyle = isDark ? "#f5f5f5" : "#1a1a1a";
        ctx.fillText(feature.label, pt.x + 9, pt.y + 4);
      }
      ctx.restore();
    }
  }

  function draw(): void {
    const canvas = canvasEl;
    if (!canvas) return;
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    canvas.width = Math.round(viewWidth * dpr);
    canvas.height = Math.round(viewHeight * dpr);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const isDark = navState.themeResolved === "dark";
    ctx.fillStyle = isDark ? "#16191f" : "#eef2f6";
    ctx.fillRect(0, 0, viewWidth, viewHeight);

    const cfg = navState.tileConfig;
    if (cfg?.kind === "image" && overlayImage) {
      const tl = projectToScreen(
        [cfg.bounds.minLon, cfg.bounds.maxLat],
        camera,
        viewWidth,
        viewHeight,
      );
      const br = projectToScreen(
        [cfg.bounds.maxLon, cfg.bounds.minLat],
        camera,
        viewWidth,
        viewHeight,
      );
      ctx.save();
      ctx.globalAlpha = navState.tileOpacity;
      ctx.drawImage(overlayImage, tl.x, tl.y, br.x - tl.x, br.y - tl.y);
      ctx.restore();
    }

    if (navState.showGrid) {
      drawGrid(ctx, isDark);
    }

    const selectedId = navState.selected?.feature.id ?? "";
    // 路線・ポリゴンを先に描画し、その上にポイントを載せる
    for (const layer of navState.layers) {
      if (!layer.visible) continue;
      for (const f of layer.features) {
        if (f.geometry.type !== "Point") {
          drawFeature(ctx, f, layer.color, f.id === selectedId, isDark);
        }
      }
    }
    for (const layer of navState.layers) {
      if (!layer.visible) continue;
      for (const f of layer.features) {
        if (f.geometry.type === "Point") {
          drawFeature(ctx, f, layer.color, f.id === selectedId, isDark);
        }
      }
    }
  }

  function handlePointerDown(ev: PointerEvent): void {
    dragging = true;
    movedDistance = 0;
    lastPointer = { x: ev.clientX, y: ev.clientY };
    (ev.currentTarget as HTMLElement).setPointerCapture(ev.pointerId);
  }

  function handlePointerMove(ev: PointerEvent): void {
    if (!dragging) return;
    const dx = ev.clientX - lastPointer.x;
    const dy = ev.clientY - lastPointer.y;
    movedDistance += Math.hypot(dx, dy);
    lastPointer = { x: ev.clientX, y: ev.clientY };
    camera = panCameraBy(camera, dx, dy);
  }

  function handlePointerUp(ev: PointerEvent): void {
    if (!dragging) return;
    dragging = false;
    if (movedDistance < 6 && canvasEl) {
      const rect = canvasEl.getBoundingClientRect();
      const pt = { x: ev.clientX - rect.left, y: ev.clientY - rect.top };
      const hit = hitTestFeatures(
        pt,
        navState.layers,
        camera,
        viewWidth,
        viewHeight,
      );
      if (hit) {
        navState.selected = {
          layerId: hit.layer.id,
          layerLabel: hit.layer.label,
          category: hit.layer.category,
          feature: hit.feature,
        };
      } else {
        navState.selected = null;
      }
    }
  }

  function handleWheel(ev: WheelEvent): void {
    ev.preventDefault();
    if (!canvasEl) return;
    const rect = canvasEl.getBoundingClientRect();
    const anchor = { x: ev.clientX - rect.left, y: ev.clientY - rect.top };
    const factor = ev.deltaY < 0 ? 1.18 : 1 / 1.18;
    camera = zoomCameraAt(camera, anchor, factor, viewWidth, viewHeight);
  }

  function focusSelectedFeature(): void {
    const sel = navState.selected;
    if (!sel) return;
    const g = sel.feature.geometry;
    const coord =
      g.type === "Point"
        ? g.coordinates
        : g.type === "LineString"
          ? g.coordinates[Math.floor(g.coordinates.length / 2)]
          : g.coordinates[0]?.[0];
    if (!coord) return;
    camera = {
      centerLon: coord[0],
      centerLat: coord[1],
      pixelsPerLonDeg: Math.max(camera.pixelsPerLonDeg, 45000),
    };
  }

  onMount(() => {
    const el = stageEl;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect) return;
      viewWidth = Math.max(240, Math.round(rect.width));
      viewHeight = Math.max(320, Math.round(rect.height));
      draw();
    });
    observer.observe(el);
    return () => observer.disconnect();
  });

  $effect(() => {
    // 状態変更を購読して再描画
    void navState.layers.map((l) => `${l.id}:${l.visible}`);
    void navState.selected;
    void navState.showGrid;
    void navState.tileOpacity;
    void navState.tileConfig;
    void navState.themeResolved;
    void camera;
    void viewWidth;
    void viewHeight;
    syncOverlayImage();
    draw();
  });

  $effect(() => {
    if (navState.fitRequestId > 0) {
      fitAll();
    }
  });
</script>

<div class={["map-layout", !panelOpen && "panel-collapsed"]}>
  {#if panelOpen}
    <aside class="panel-column">
      <MapLayerPanel onSelectFeature={focusSelectedFeature} />
    </aside>
  {/if}

  <section class="map-stage surface-container-low" bind:this={stageEl}>
    <canvas
      bind:this={canvasEl}
      class="map-canvas"
      onpointerdown={handlePointerDown}
      onpointermove={handlePointerMove}
      onpointerup={handlePointerUp}
      onpointercancel={handlePointerUp}
      onwheel={handleWheel}
    ></canvas>

    <div class="map-toolbar">
      <button
        type="button"
        class="circle small surface-container-high"
        title={panelOpen ? "パネルを隠す" : "パネルを表示"}
        aria-label={panelOpen ? "パネルを隠す" : "パネルを表示"}
        onclick={() => (panelOpen = !panelOpen)}
      >
        <i>{panelOpen ? "left_panel_close" : "left_panel_open"}</i>
      </button>
      <button
        type="button"
        class="circle small surface-container-high"
        title="拡大"
        aria-label="拡大"
        onclick={() =>
          (camera = zoomCameraAt(
            camera,
            { x: viewWidth / 2, y: viewHeight / 2 },
            1.3,
            viewWidth,
            viewHeight,
          ))}
      >
        <i>add</i>
      </button>
      <button
        type="button"
        class="circle small surface-container-high"
        title="縮小"
        aria-label="縮小"
        onclick={() =>
          (camera = zoomCameraAt(
            camera,
            { x: viewWidth / 2, y: viewHeight / 2 },
            1 / 1.3,
            viewWidth,
            viewHeight,
          ))}
      >
        <i>remove</i>
      </button>
      <button
        type="button"
        class="circle small surface-container-high"
        title="全体表示"
        aria-label="全体表示"
        onclick={requestFitToLayers}
      >
        <i>fit_screen</i>
      </button>
    </div>

    {#if navState.selected}
      <div class="detail-overlay">
        <MapDetailCard
          selected={navState.selected}
          onClose={() => (navState.selected = null)}
        />
      </div>
    {/if}

    {#if navState.loading}
      <div class="status-chip surface-container-high">
        <progress class="circle small"></progress>
        <span>レイヤー読込中…</span>
      </div>
    {/if}
  </section>
</div>

<style>
  .map-layout {
    display: grid;
    grid-template-columns: minmax(260px, 320px) minmax(0, 1fr);
    gap: 0.75rem;
    align-items: start;
  }

  .map-layout.panel-collapsed {
    grid-template-columns: minmax(0, 1fr);
  }

  .panel-column {
    min-inline-size: 0;
  }

  .map-stage {
    position: relative;
    min-inline-size: 0;
    inline-size: 100%;
    block-size: calc(100dvh - 5.5rem);
    min-block-size: 420px;
    border-radius: 1rem;
    overflow: hidden;
    border: 1px solid var(--outline-variant);
  }

  .map-canvas {
    display: block;
    inline-size: 100%;
    block-size: 100%;
    touch-action: none;
    cursor: grab;
  }

  .map-canvas:active {
    cursor: grabbing;
  }

  .map-toolbar {
    position: absolute;
    top: 0.75rem;
    right: 0.75rem;
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
  }

  .detail-overlay {
    position: absolute;
    left: 0.75rem;
    bottom: 0.75rem;
    max-inline-size: min(340px, calc(100% - 1.5rem));
  }

  .status-chip {
    position: absolute;
    top: 0.75rem;
    left: 0.75rem;
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.35rem 0.75rem;
    border-radius: 999px;
    font-size: 0.85rem;
  }

  @media (max-width: 820px) {
    .map-layout {
      grid-template-columns: minmax(0, 1fr);
    }

    .map-stage {
      block-size: 56dvh;
      min-block-size: 360px;
    }
  }
</style>
