<!-- デスクトップ / Web PWA 共通のアプリタイトルバー（メニュー・状態バッジ・更新通知・Web 限定配布リンク・テーマ切替統合） -->
<script lang="ts">
  import type { TitlebarAction, TitlebarBadge, TitlebarMenu } from "aquarim";
  import { BarTitle as AquarimBarTitle } from "aquarim/svelte";
  import {
    MACHIRUN_DOWNLOAD_SITE_URL,
    MACHIRUN_PASSENGER_PORTAL_URL,
  } from "../core/cloudConfig.ts";
  import { resolveOscRelayRoleDisplay } from "../core/oscBridge.ts";
  import { IS_TAURI } from "../core/platform.ts";
  import {
    applyDesktopUpdate,
    desktopState,
    handleStartOsc,
    handleStopOsc,
  } from "../states/desktopState.svelte.ts";
  import { InfoState } from "../states/infoState.svelte.ts";
  import { mapState } from "../states/mapState.svelte.ts";
  import { loadNavigatorMap } from "../states/routeState.svelte.ts";
  import { searchState } from "../states/searchState.svelte.ts";
  import { uiState } from "../states/uiState.svelte.ts";
  import {
    toggleVrOverlayRunning,
    vrOverlayState,
  } from "../states/vrOverlayState.svelte.ts";
  import { windowState } from "../states/windowState.svelte.ts";

  let {
    title = "Machirun Navigator",
    version = __APP_VERSION__,
  }: {
    /** タイトルバーに表示するアプリ名 */
    title?: string;
    /** タイトルバーに表示するバージョン文字列 */
    version?: string;
  } = $props();

  const infoState = new InfoState();
  const iconSrc = `${import.meta.env.BASE_URL}icon.svg`;

  function resolveOscBadgeSpec(): TitlebarBadge {
    const oscDisplay = resolveOscRelayRoleDisplay(desktopState.oscRelayRole);
    if (desktopState.oscRelayRole === "conflict") {
      return {
        id: "osc-status",
        label: "OSC 競合",
        icon: "warning",
        tone: "error",
        dot: false,
        title: "VRChat 現在地連携の設定を開く",
        onClick: () => uiState.openSettingsDialog("integration"),
      };
    }
    if (desktopState.oscListening) {
      return {
        id: "osc-status",
        label: `OSC: ${oscDisplay.label}`,
        icon: "wifi_tethering",
        tone: desktopState.latestPosition ? "primary" : "secondary",
        dot: true,
        title: "VRChat 現在地連携の設定を開く",
        onClick: () => uiState.openSettingsDialog("integration"),
      };
    }
    return {
      id: "osc-status",
      label: "OSC 停止中",
      icon: "wifi_tethering_off",
      tone: "neutral",
      dot: false,
      title: "VRChat 現在地連携の設定を開く",
      onClick: () => uiState.openSettingsDialog("integration"),
    };
  }

  const badges = $derived<readonly TitlebarBadge[]>(
    IS_TAURI ? [resolveOscBadgeSpec()] : [],
  );

  function buildMenus(): TitlebarMenu[] {
    const viewMenu: TitlebarMenu = {
      id: "view",
      label: "表示",
      items: [
        {
          id: "tab-explore",
          label: "地図探索",
          icon: "explore",
          role: "menuitemradio",
          checked: !uiState.drawerOpen && !uiState.settingsOpen,
          onSelect: () => uiState.selectWorkspaceTab("explore"),
        },
        {
          id: "tab-route",
          label: "経路案内パネル",
          icon: "route",
          role: "menuitemradio",
          checked: uiState.drawerOpen && uiState.activeTab === "route",
          onSelect: () => uiState.selectWorkspaceTab("route"),
        },
        {
          id: "tab-layers",
          label: "レイヤー・背景パネル",
          icon: "layers",
          role: "menuitemradio",
          checked: uiState.drawerOpen && uiState.activeTab === "layers",
          onSelect: () => uiState.selectWorkspaceTab("layers"),
        },
        { kind: "separator" },
        {
          id: "reload-map",
          label: "最新の地図に更新",
          icon: "refresh",
          onSelect: () => {
            void loadNavigatorMap({
              bustCache: true,
              preserveViewport: true,
              activeCategoryChipId: searchState.activeChipId,
            });
          },
        },
        {
          id: "fit-all",
          label: "地図全体を表示",
          icon: "fit_screen",
          onSelect: () => mapState.fitAllVisibleLayers(),
        },
        { kind: "separator" },
        {
          id: "open-settings",
          label: "設定...",
          icon: "settings",
          shortcut: "Ctrl+,",
          onSelect: () => uiState.openSettingsDialog("map"),
        },
      ],
    };

    const helpMenu: TitlebarMenu = {
      id: "help",
      label: "ヘルプ",
      dot: IS_TAURI && desktopState.availableUpdate !== null,
      items: [
        {
          id: "open-about",
          label: "ソフトウェア情報・使い方ガイド",
          icon: "info",
          badge:
            IS_TAURI && desktopState.availableUpdate
              ? `v${desktopState.availableUpdate.version}`
              : undefined,
          onSelect: () => uiState.openSettingsDialog("about"),
        },
        { kind: "separator" },
        ...(!IS_TAURI
          ? [
              {
                id: "download-desktop-menu",
                label: "デスクトップ版をダウンロード",
                icon: "download",
                onSelect: () =>
                  void infoState.openExternalUrl(MACHIRUN_DOWNLOAD_SITE_URL),
              },
            ]
          : []),
        {
          id: "open-portal",
          label: "Machirun ポータル",
          icon: "directions_bus",
          onSelect: () =>
            void infoState.openExternalUrl(MACHIRUN_PASSENGER_PORTAL_URL),
        },
        {
          id: "open-issues",
          label: "不具合報告・要望 (Issues)",
          icon: "bug_report",
          onSelect: () => void infoState.openExternalUrl(infoState.issuesUrl),
        },
      ],
    };

    if (!IS_TAURI) {
      return [viewMenu, helpMenu];
    }

    const toolsMenu: TitlebarMenu = {
      id: "tools",
      label: "連携",
      dot: desktopState.oscListening || vrOverlayState.status.running,
      items: [
        {
          id: "toggle-osc",
          label: desktopState.oscListening
            ? "VRChat 現在地連携を停止"
            : "VRChat 現在地連携を開始",
          icon: desktopState.oscListening ? "stop_circle" : "play_arrow",
          dot: desktopState.oscListening,
          onSelect: () => {
            if (desktopState.oscListening) {
              void handleStopOsc();
            } else {
              void handleStartOsc();
            }
          },
        },
        {
          id: "toggle-vr",
          label: vrOverlayState.status.running
            ? "VR オーバーレイを停止"
            : "VR オーバーレイを開始",
          icon: "vrpano",
          dot: vrOverlayState.status.running,
          onSelect: () => void toggleVrOverlayRunning(),
        },
      ],
    };

    return [viewMenu, toolsMenu, helpMenu];
  }

  function buildTitlebarActions(): TitlebarAction[] {
    if (IS_TAURI) {
      const update = desktopState.availableUpdate;
      if (!update) return [];
      const label = desktopState.isUpdating
        ? `更新中 (${desktopState.updateProgress}%)`
        : `v${update.version}`;
      return [
        {
          id: "desktop-update",
          label,
          icon: "system_update",
          tone: "primary",
          variant: "chip",
          disabled: desktopState.isUpdating,
          title: `最新バージョン v${update.version} が利用可能です`,
          onClick: () => {
            void applyDesktopUpdate("same-major");
          },
        },
      ];
    }
    return [
      {
        id: "download-desktop",
        icon: "download",
        tone: "neutral",
        title: "デスクトップ版をダウンロード",
        ariaLabel: "デスクトップ版をダウンロード",
        onClick: () => {
          void infoState.openExternalUrl(MACHIRUN_DOWNLOAD_SITE_URL);
        },
      },
    ];
  }

  const menus = $derived<readonly TitlebarMenu[]>(buildMenus());
  const actions = $derived<readonly TitlebarAction[]>(buildTitlebarActions());
</script>

<AquarimBarTitle
  {title}
  {version}
  {iconSrc}
  titleAlign="left"
  visibility="always"
  position="flow"
  enableShortcuts={false}
  {menus}
  {badges}
  {actions}
  showThemeToggle={true}
  themeMode={uiState.themeMode}
  onToggleTheme={() => uiState.cycleTheme()}
  windowAdapter={windowState.adapter}
/>
