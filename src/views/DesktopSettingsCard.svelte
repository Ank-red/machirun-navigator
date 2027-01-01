<!-- Tauri デスクトップ専用：VRChat 現在地連携・SteamVR オーバーレイ・匿名移動ログ送信カード -->
<script lang="ts">
  import type { RadioOption, SegmentedItem, ToneRole } from "aquarim";
  import {
    Accordion,
    Badge,
    Button,
    Callout,
    Card,
    Chip,
    NumberInput,
    RadioGroup,
    SegmentedButton,
    Switch,
    TextInput,
  } from "aquarim/svelte";
  import { onMount } from "svelte";
  import {
    resolveOscRelayRoleDisplay,
    validateOscHost,
    validateOscPort,
  } from "../core/oscBridge.ts";
  import { IS_TAURI } from "../core/platform.ts";
  import type { OscBindMode } from "../core/types.ts";
  import {
    resolveHeadLockedPlacementOptionId,
    VR_HEAD_LOCKED_PLACEMENT_OPTIONS,
    VR_MOUNT_PRESET_OPTIONS,
  } from "../core/vrOverlay.ts";
  import type {
    MountPreset,
    PanelPlacement,
    VrHeadLockedPlacementOptionId,
  } from "../core/vrOverlay.ts";
  import {
    desktopState,
    flushTelemetryNow,
    handleStartOsc,
    handleStopOsc,
    persistOscConnectionFields,
    setOscBindMode,
    setTelemetryOptIn,
  } from "../states/desktopState.svelte.ts";
  import {
    refreshVrOverlayPreview,
    selectVrOverlayHeadLockedPreset,
    selectVrOverlayMountPreset,
    selectVrOverlayPlacement,
    setVrPreviewVisible,
    switchVrPeerApp,
    toggleVrOverlayRunning,
    vrOverlayState,
  } from "../states/vrOverlayState.svelte.ts";

  const OSC_MODE_OPTIONS: readonly SegmentedItem<OscBindMode>[] = [
    { value: "auto", label: "自動（空きポート）" },
    { value: "manual", label: "固定ポート共有" },
  ];

  const VR_PLACEMENT_OPTIONS: readonly SegmentedItem<PanelPlacement>[] = [
    { value: "wrist", label: "左手首", icon: "watch" },
    {
      value: "headLocked",
      label: "視界固定",
      icon: "center_focus_strong",
    },
  ];

  const MOUNT_RADIO_OPTIONS: readonly RadioOption<MountPreset>[] =
    VR_MOUNT_PRESET_OPTIONS.map((opt) => ({
      value: opt.value,
      label: opt.label,
    }));

  const HEAD_LOCKED_RADIO_OPTIONS: readonly RadioOption<VrHeadLockedPlacementOptionId>[] =
    VR_HEAD_LOCKED_PLACEMENT_OPTIONS.map((opt) => ({
      value: opt.id,
      label: opt.label,
    }));

  const {
    section = "all",
    headingLevel,
  }: {
    /** 表示セクション（既定 `"all"`、`SettingsDialog` では個別カテゴリ指定） */
    section?: "all" | "vr" | "osc-telemetry";
    /** カード見出しレベル（省略時は `section === "all"` で `3`、設定ダイアログ内は `4`） */
    headingLevel?: 3 | 4;
  } = $props();

  const effectiveHeadingLevel = $derived<3 | 4>(
    headingLevel ?? (section === "all" ? 3 : 4),
  );
  const showOscTelemetry = $derived(
    section === "all" || section === "osc-telemetry",
  );
  const showVr = $derived(section === "all" || section === "vr");

  const oscRoleDisplay = $derived(
    resolveOscRelayRoleDisplay(desktopState.oscRelayRole),
  );

  const oscHostError = $derived.by(() => {
    const check = validateOscHost(desktopState.oscHost);
    return check.ok ? undefined : check.error;
  });

  const oscPortError = $derived.by(() => {
    const check = validateOscPort(desktopState.oscPort);
    return check.ok ? undefined : check.error;
  });

  const oscStatusText = $derived.by(() => {
    if (desktopState.oscListening) {
      const portPart = desktopState.oscBoundPort
        ? ` / UDP ${desktopState.oscBoundPort}`
        : "";
      return `接続待機・受信中（${oscRoleDisplay.label}${portPart}）`;
    }
    if (desktopState.oscRelayRole === "conflict") {
      return "ポート競合により停止中";
    }
    return "停止中";
  });

  const vrStatusLabel = $derived.by(() => {
    if (!vrOverlayState.status.running) return "停止中";
    if (!vrOverlayState.status.steamvrConnected) return "SteamVR 待機中";
    return vrOverlayState.status.visible ? "VR 表示中" : "待機中";
  });

  const vrStatusTone = $derived.by<ToneRole>(() => {
    if (!vrOverlayState.status.running) return "neutral";
    return vrOverlayState.status.steamvrConnected ? "primary" : "secondary";
  });

  const activeHeadLockedPresetId = $derived(
    resolveHeadLockedPlacementOptionId(vrOverlayState.config.headLocked),
  );

  function isMountPreset(val: string): val is MountPreset {
    return VR_MOUNT_PRESET_OPTIONS.some((opt) => opt.value === val);
  }

  function isHeadLockedOptionId(
    val: string,
  ): val is VrHeadLockedPlacementOptionId {
    return VR_HEAD_LOCKED_PLACEMENT_OPTIONS.some((opt) => opt.id === val);
  }

  onMount(() => {
    if (!IS_TAURI || !showVr) return undefined;
    setVrPreviewVisible(true);
    return () => {
      setVrPreviewVisible(false);
    };
  });
</script>

{#if IS_TAURI}
  <div class="aq-stack aq-gap-4">
    {#if showOscTelemetry}
      <Card
        as="article"
        headingLevel={effectiveHeadingLevel}
        title="VRChat 現在地連携"
        subtitle="VRChat のカメラ位置を受信し、地図上に現在地マーカーを表示します。"
        icon="sensors"
      >
        {#snippet headerActions()}
          <Badge value={oscRoleDisplay.label} tone={oscRoleDisplay.tone} />
        {/snippet}

        <div class="aq-stack aq-gap-3">
          <div class="aq-cluster">
            {#if desktopState.oscListening}
              <Button
                variant="filled"
                tone="error"
                size="sm"
                icon="stop_circle"
                onClick={() => void handleStopOsc()}
              >
                VRChat 現在地連携を停止
              </Button>
            {:else}
              <Button
                variant="filled"
                size="sm"
                icon="play_arrow"
                onClick={() => void handleStartOsc()}
              >
                VRChat 現在地連携を開始
              </Button>
            {/if}
          </div>

          <div class="status-line">状態: {oscStatusText}</div>

          {#if desktopState.latestPosition}
            <div class="pose-box mono">
              <div>
                X: {desktopState.latestPosition.x.toFixed(1)} / Y: {desktopState.latestPosition.y.toFixed(
                  1,
                )} / Z: {desktopState.latestPosition.z.toFixed(1)}
              </div>
              {#if desktopState.latestPosition.headingCalibrated}
                <div class="calibrated-note">
                  方位補正済み（オフセット: {Math.round(
                    desktopState.latestPosition.headingOffsetDeg ?? 0,
                  )}°）
                </div>
              {/if}
            </div>
          {/if}

          {#if desktopState.oscError}
            <Callout tone="error">{desktopState.oscError}</Callout>
          {/if}

          <Accordion
            title="接続方式・ポート詳細設定（通常は変更不要）"
            icon="tune"
          >
            <div class="aq-stack aq-gap-3">
              <SegmentedButton
                value={desktopState.oscMode}
                options={OSC_MODE_OPTIONS}
                label="OSC ポート割当方式"
                description={desktopState.oscMode === "auto"
                  ? "OSCQuery で空きポートを自動割当し、9001 番ポートの競合を回避します。"
                  : "指定した固定ポートで待ち受け、対応アプリ間で座標を共有中継します。"}
                disabled={desktopState.oscListening}
                onChange={(val) =>
                  setOscBindMode(val === "manual" ? "manual" : "auto")}
              />

              <div class="osc-grid">
                <TextInput
                  bind:value={desktopState.oscHost}
                  label="ホスト"
                  ariaLabel="OSC 受信ホスト"
                  error={oscHostError}
                  disabled={desktopState.oscListening}
                  onChange={() => persistOscConnectionFields()}
                />
                <NumberInput
                  bind:value={desktopState.oscPort}
                  min={1}
                  max={65535}
                  step={1}
                  label={desktopState.oscMode === "auto"
                    ? "フォールバックポート"
                    : "受信ポート"}
                  ariaLabel="OSC 受信ポート"
                  error={oscPortError}
                  disabled={desktopState.oscListening}
                  onChange={() => persistOscConnectionFields()}
                />
              </div>
            </div>
          </Accordion>
        </div>
      </Card>

      <Card
        as="article"
        headingLevel={effectiveHeadingLevel}
        title="匿名移動ログの送信協力"
        icon="shield"
      >
        <div class="aq-stack aq-gap-3">
          <Switch
            checked={desktopState.telemetryOptedIn}
            label="匿名移動ログの送信に協力する"
            description="道路網の自動構築に活用されます（既定オフ・E2EE 暗号化送信）"
            onChange={(checked) => setTelemetryOptIn(checked)}
          />

          <div class="aq-cluster telemetry-row">
            <span class="status-line">
              送信待ち: <span class="mono"
                >{desktopState.telemetryBufferedCount}</span
              > 件
            </span>
            <Button
              variant="outlined"
              size="sm"
              icon="send"
              loading={desktopState.telemetryBusy}
              disabled={!desktopState.telemetryOptedIn ||
                desktopState.telemetryBusy ||
                desktopState.telemetryBufferedCount === 0}
              onClick={() => void flushTelemetryNow()}
            >
              {desktopState.telemetryBusy ? "送信中…" : "今すぐ送信"}
            </Button>
          </div>

          {#if desktopState.telemetryOptedIn && desktopState.telemetryOwnerRole === "standby"}
            <Callout tone="info">
              現在 {desktopState.telemetryOwnerName ?? "他の対応アプリ"} が代表して送信を担当しているため、このアプリからの重複送信は自動待機中です。
            </Callout>
          {/if}
          {#if desktopState.telemetryNotice}
            <Callout tone="success">{desktopState.telemetryNotice}</Callout>
          {/if}
          {#if desktopState.telemetryError}
            <Callout tone="error">{desktopState.telemetryError}</Callout>
          {/if}
        </div>
      </Card>
    {/if}

    {#if showVr}
      <Card
        as="article"
        headingLevel={effectiveHeadingLevel}
        title="SteamVR オーバーレイ"
        subtitle="SteamVR 起動時のみ自動で接続し、周辺の道路地図と次の案内を VR 空間に表示します（強制起動は行いません）。"
        icon="vrpano"
      >
        {#snippet headerActions()}
          <Badge value={vrStatusLabel} tone={vrStatusTone} />
        {/snippet}

        <div class="aq-stack aq-gap-3">
          <div class="aq-cluster">
            <Button
              variant="filled"
              tone={vrOverlayState.status.running ? "error" : "primary"}
              size="sm"
              icon={vrOverlayState.status.running
                ? "stop_circle"
                : "play_arrow"}
              loading={vrOverlayState.isBusy}
              disabled={vrOverlayState.isBusy}
              onClick={() => void toggleVrOverlayRunning()}
            >
              {vrOverlayState.status.running
                ? "VR オーバーレイを停止"
                : "VR オーバーレイを開始"}
            </Button>
          </div>

          <SegmentedButton
            value={vrOverlayState.config.placement}
            options={VR_PLACEMENT_OPTIONS}
            label="VR パネル配置"
            disabled={vrOverlayState.isBusy}
            onChange={(val) =>
              void selectVrOverlayPlacement(
                val === "headLocked" ? "headLocked" : "wrist",
              )}
          />

          {#if vrOverlayState.config.placement === "wrist"}
            <RadioGroup
              value={vrOverlayState.config.mountPreset}
              options={MOUNT_RADIO_OPTIONS}
              variant="card"
              label="手装着の位置"
              disabled={vrOverlayState.isBusy}
              onChange={(val) => {
                if (isMountPreset(val)) {
                  void selectVrOverlayMountPreset(val);
                }
              }}
            />
          {:else}
            <RadioGroup
              value={activeHeadLockedPresetId}
              options={HEAD_LOCKED_RADIO_OPTIONS}
              variant="card"
              label="視界固定時の配置"
              disabled={vrOverlayState.isBusy}
              onChange={(val) => {
                if (isHeadLockedOptionId(val)) {
                  void selectVrOverlayHeadLockedPreset(val);
                }
              }}
            />
          {/if}

          {#if vrOverlayState.previewDataUrl}
            <div class="vr-preview">
              <img
                src={vrOverlayState.previewDataUrl}
                alt="VR オーバーレイの表示プレビュー"
                class="vr-preview-img"
              />
            </div>
          {/if}

          <div class="aq-cluster telemetry-row">
            <span class="aq-muted status-line">
              {vrOverlayState.status.backendName}
            </span>
            <Button
              variant="outlined"
              size="sm"
              icon="refresh"
              disabled={vrOverlayState.isRenderingPreview}
              onClick={() => void refreshVrOverlayPreview({ force: true })}
            >
              プレビュー更新
            </Button>
          </div>

          {#if vrOverlayState.status.peers.length >= 2}
            <div class="aq-cluster">
              <span class="aq-muted status-line">共存アプリ:</span>
              {#each vrOverlayState.status.peers as peer (peer.appId)}
                <Chip
                  label={peer.shortLabel}
                  selected={vrOverlayState.status.activePeerId === peer.appId}
                  onClick={() => void switchVrPeerApp(peer.appId)}
                />
              {/each}
            </div>
          {/if}

          {#if vrOverlayState.errorMessage}
            <Callout tone="error">{vrOverlayState.errorMessage}</Callout>
          {:else if vrOverlayState.status.lastError}
            <p class="aq-muted status-line">
              {vrOverlayState.status.lastError}
            </p>
          {/if}
        </div>
      </Card>
    {/if}
  </div>
{/if}

<style>
  .calibrated-note {
    color: var(--primary);
  }

  .osc-grid {
    display: grid;
    grid-template-columns: minmax(0, 1.2fr) minmax(0, 1.1fr);
    gap: var(--aq-space-2);
  }

  .pose-box {
    padding: var(--aq-space-2) var(--aq-space-3);
    font-size: 0.82rem;
    background-color: var(--surface-container-low);
    border-radius: var(--aq-radius-sm);
  }

  .status-line {
    margin: 0;
    font-size: 0.82rem;
  }

  .telemetry-row {
    justify-content: space-between;
    align-items: center;
  }

  .vr-preview {
    display: flex;
    justify-content: center;
    align-items: center;
    max-block-size: 13rem;
    padding: 0.35rem;
    overflow: hidden;
    background-color: var(--surface-container-low);
    border: 1px solid var(--outline-variant);
    border-radius: var(--aq-radius-md);
  }

  .vr-preview-img {
    max-inline-size: 100%;
    max-block-size: 12rem;
    object-fit: contain;
  }

  @media (max-width: 480px) {
    .osc-grid {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
