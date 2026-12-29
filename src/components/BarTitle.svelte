<!-- デスクトップ / Web PWA 共通のアプリタイトルバー（更新通知・Web 限定配布リンク・テーマ切替統合） -->
<script lang="ts">
  import { BarTitle as ToolkitBarTitle } from "@ankred/toolkit-ui/svelte";
  import type { TitlebarAction } from "@ankred/toolkit-ui/types";
  import { MACHIRUN_DOWNLOAD_SITE_URL } from "../core/cloudConfig.ts";
  import { IS_TAURI } from "../core/platform.ts";
  import {
    applyDesktopUpdate,
    desktopState,
  } from "../states/desktopState.svelte.ts";
  import { uiState } from "../states/uiState.svelte.ts";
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
          icon: "system_update_alt",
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
        label: "デスクトップ版",
        icon: "download",
        tone: "neutral",
        variant: "chip",
        title: "デスクトップ版をダウンロード",
        ariaLabel: "デスクトップ版をダウンロード",
        onClick: () => {
          window.open(
            MACHIRUN_DOWNLOAD_SITE_URL,
            "_blank",
            "noopener,noreferrer",
          );
        },
      },
    ];
  }

  const actions = $derived<readonly TitlebarAction[]>(buildTitlebarActions());
</script>

<ToolkitBarTitle
  {title}
  {version}
  icon="map"
  visibility="always"
  position="flow"
  {actions}
  showThemeToggle={true}
  themeMode={uiState.themeMode}
  onToggleTheme={() => uiState.cycleTheme()}
  windowAdapter={windowState.adapter}
/>
