<!-- ソフトウェア情報・自動更新（Tauri のみ）・ガイド・ライセンス・変更履歴画面 -->
<script lang="ts">
  import BrandWordmark from "../components/BrandWordmark.svelte";
  import { IS_TAURI } from "../core/platform.ts";
  import {
    applyDesktopUpdate,
    desktopState,
  } from "../states/desktopState.svelte.ts";
  import { InfoState } from "../states/infoState.svelte.ts";

  const state = new InfoState();
  const downloadBytesLabel = $derived(
    state.formatDownloadBytes(desktopState.updateProgressEvent),
  );

  /** 内蔵ガイド内の外部リンククリックをデスクトップ版では外部ブラウザへ委譲する */
  function delegateExternalLinks(node: HTMLElement): () => void {
    const handleClick = (event: MouseEvent): void => {
      if (!IS_TAURI) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest("a[href]");
      if (!(anchor instanceof HTMLAnchorElement)) return;
      const rawHref = anchor.getAttribute("href")?.trim() ?? "";
      if (!rawHref || rawHref.startsWith("#")) return;
      if (!/^https?:/i.test(rawHref)) return;
      event.preventDefault();
      void state.openExternalUrl(rawHref);
    };
    node.addEventListener("click", handleClick);
    return () => {
      node.removeEventListener("click", handleClick);
    };
  }
</script>

<section class="info-container">
  <article class="border round info-card">
    <div class="row wrap card-header">
      <div class="max min-zero">
        <div class="row compact-row hero-brand-row">
          <i class="primary-text hero-brand-icon" aria-hidden="true">map</i>
          <BrandWordmark
            height="var(--hero-wordmark-h, 2.375rem)"
            alt={state.title}
          />
        </div>
        <div class="row wrap badge-row">
          <span class="chip small primary bold">v{state.version}</span>
          <span class="chip small border">{state.license}</span>
          <span class="small-text muted">by {state.authorName}</span>
        </div>
      </div>

      <div class="row wrap link-actions">
        {#if !IS_TAURI}
          <a
            class="button primary small"
            href={state.downloadSiteUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            <i>install_desktop</i>
            <span>デスクトップ版をダウンロード</span>
          </a>
        {:else}
          <button
            type="button"
            class="border small"
            onclick={() => void state.openExternalUrl(state.homepageUrl)}
          >
            <i>map</i>
            <span>Web 版マップ</span>
          </button>
          <button
            type="button"
            class="border small"
            onclick={() => void state.openExternalUrl(state.downloadSiteUrl)}
          >
            <i>download</i>
            <span>配布サイト</span>
          </button>
        {/if}
        <button
          type="button"
          class="border small"
          onclick={() => void state.openExternalUrl(state.repositoryUrl)}
        >
          <i>code</i>
          <span>GitHub</span>
        </button>
        <button
          type="button"
          class="border small"
          onclick={() => void state.openExternalUrl(state.issuesUrl)}
        >
          <i>bug_report</i>
          <span>Issues</span>
        </button>
        {#if !IS_TAURI}
          <button
            type="button"
            class="border small"
            onclick={() => void state.openExternalUrl(state.portalUrl)}
          >
            <i>directions_bus</i>
            <span>Machirun ポータル</span>
          </button>
        {/if}
      </div>
    </div>

    <p class="no-margin small-text muted description-text">
      {state.description}
    </p>
  </article>

  {#if IS_TAURI}
    <article class="border round info-card">
      <div class="row wrap card-header">
        <h6 class="max no-margin section-heading">
          <i>system_update</i>
          <span>ソフトウェア更新</span>
        </h6>

        <div class="row wrap channel-controls">
          <div role="group" aria-label="更新チャンネル" class="row compact-row">
            {#each state.channelOptions as opt (opt.value)}
              <button
                type="button"
                class={state.updateChannel === opt.value
                  ? "primary small"
                  : "border small"}
                aria-pressed={state.updateChannel === opt.value}
                disabled={state.isCheckingUpdate || desktopState.isUpdating}
                onclick={() => {
                  if (state.updateChannel !== opt.value) {
                    void state.changeChannel(
                      opt.value,
                      (summary) => {
                        desktopState.availableUpdate = summary.sameMajor;
                        desktopState.availableMajorUpdate =
                          summary.majorUpgrade;
                      },
                      desktopState.isUpdating,
                    );
                  }
                }}
              >
                <span>{opt.label}</span>
              </button>
            {/each}
          </div>

          <button
            type="button"
            class="border small"
            disabled={state.isCheckingUpdate || desktopState.isUpdating}
            onclick={() =>
              void state.checkUpdate((summary) => {
                desktopState.availableUpdate = summary.sameMajor;
                desktopState.availableMajorUpdate = summary.majorUpgrade;
              }, desktopState.isUpdating)}
          >
            <i>refresh</i>
            <span>{state.isCheckingUpdate ? "確認中..." : "更新を確認"}</span>
          </button>
        </div>
      </div>

      <div class="section-body">
        {#if state.isCheckingUpdate}
          <div class="status-panel fill round row compact-row small-text muted">
            <progress class="circle small"></progress>
            <span>最新リリースを確認しています...</span>
          </div>
        {:else if desktopState.isUpdating}
          <div class="status-panel fill round download-box">
            <div class="row compact-row">
              <span class="small-text bold max">
                アップデートをダウンロード・適用しています...
              </span>
              <span class="small-text bold">{desktopState.updateProgress}%</span
              >
            </div>
            <progress value={desktopState.updateProgress} max="100"></progress>
            {#if downloadBytesLabel}
              <div class="small-text muted">{downloadBytesLabel}</div>
            {/if}
          </div>
        {:else if desktopState.availableUpdate}
          <div class="status-panel fill round download-box">
            <div class="row wrap card-header">
              <div class="max min-zero">
                <div class="bold">
                  新しいバージョン v{desktopState.availableUpdate.version} が利用可能です
                </div>
                <div class="small-text muted">現在: v{state.version}</div>
              </div>
              <button
                type="button"
                class="primary small"
                onclick={() => void applyDesktopUpdate("same-major")}
              >
                <i>download</i>
                <span>ダウンロードして更新・再起動</span>
              </button>
            </div>
          </div>
        {:else if state.updateErrorMessage || desktopState.updateError}
          <div class="status-panel error-container round small-text">
            {state.updateErrorMessage || desktopState.updateError}
          </div>
        {:else if state.updateStatusMessage}
          <div class="status-panel fill round row compact-row small-text">
            <i class="primary-text">check_circle</i>
            <span>{state.updateStatusMessage}</span>
          </div>
        {:else}
          <div class="status-panel fill round small-text muted">
            「更新を確認」で最新リリースを確認できます。
          </div>
        {/if}

        {#if !state.isCheckingUpdate && !desktopState.isUpdating && desktopState.availableMajorUpdate}
          <div class="status-panel round major-update-panel">
            <div class="row wrap card-header">
              <div class="max min-zero">
                <div class="bold">
                  大型アップデート v{desktopState.availableMajorUpdate.version} が利用可能です
                </div>
              </div>
              <button
                type="button"
                class="small border"
                disabled={desktopState.availableUpdate !== null}
                onclick={() => void applyDesktopUpdate("major")}
              >
                <i>upgrade</i>
                <span>大型アップデートを適用</span>
              </button>
            </div>
          </div>
        {/if}
      </div>
    </article>
  {:else}
    <article class="border round info-card">
      <div class="row wrap card-header">
        <div class="max min-zero">
          <h6 class="no-margin section-heading">
            <i>desktop_windows</i>
            <span>デスクトップ版アプリ</span>
          </h6>
          <p class="no-margin small-text muted description-text">
            VRChat 現在地連携・SteamVR
            オーバーレイ（手首／視界固定パッシブミニマップ）・自動更新を利用したい場合は、Windows
            / Linux 向けデスクトップ版を配布ページから入手できます。
          </p>
        </div>
        <a
          class="button primary small"
          href={state.downloadSiteUrl}
          target="_blank"
          rel="noopener noreferrer"
        >
          <i>install_desktop</i>
          <span>配布ページを開く</span>
        </a>
      </div>
    </article>
  {/if}

  {#if state.readmeHtml}
    <article class="border round info-card">
      <h6 class="no-margin section-heading">
        <i>menu_book</i>
        <span>使い方・概要ガイド</span>
      </h6>
      <div class="section-body readme-content" {@attach delegateExternalLinks}>
        <!-- eslint-disable-next-line svelte/no-at-html-tags -->
        {@html state.readmeHtml}
      </div>
    </article>
  {/if}

  <article class="border round info-card">
    <h6 class="no-margin section-heading">
      <i>gavel</i>
      <span>ライセンス・サードパーティ帰属表示</span>
    </h6>
    <div class="section-body attribution-list">
      {#each state.licenseAttributions as item (item.name)}
        <div class="attribution-row fill round">
          <div class="max min-zero">
            <div class="row wrap compact-row">
              <strong>{item.name}</strong>
              <span class="chip tiny border">{item.license}</span>
            </div>
            <p class="small-text muted no-margin">{item.description}</p>
          </div>
          <button
            type="button"
            class="border small"
            onclick={() => void state.openExternalUrl(item.url)}
          >
            <i>open_in_new</i>
            <span>詳細</span>
          </button>
        </div>
      {/each}
    </div>
  </article>

  {#if state.sections.length > 0}
    <article class="border round info-card">
      <h6 class="no-margin section-heading">
        <i>history</i>
        <span>変更履歴</span>
      </h6>
      <div class="section-body changelog-list">
        {#each state.sections as sec, idx (`${sec.version}-${idx}`)}
          <details class="fill round release-details" open={idx === 0}>
            <summary class="release-summary">
              <span class="chip small primary bold">{sec.version}</span>
              {#if sec.date}
                <span class="small-text muted">{sec.date}</span>
              {/if}
            </summary>
            <div class="release-body">
              {#each sec.categories as cat (cat.key)}
                <div>
                  <span class="chip tiny border">{cat.label}</span>
                  <ul>
                    {#each cat.commits as commit (commit.hash)}
                      <li class="small-text">
                        {commit.message} <code>{commit.hash}</code>
                      </li>
                    {/each}
                  </ul>
                </div>
              {/each}
            </div>
          </details>
        {/each}
      </div>
    </article>
  {/if}
</section>

<style>
  .info-container {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    margin: 0 auto;
    max-inline-size: 62rem;
    padding-bottom: 2rem;
  }

  .info-card {
    margin: 0;
    padding: 1.25rem;
  }

  .card-header,
  .badge-row,
  .compact-row,
  .channel-controls,
  .link-actions {
    align-items: center;
    gap: 0.5rem;
  }

  .hero-brand-row {
    min-inline-size: 0;
    --hero-wordmark-h: 2.375rem;
  }

  .hero-brand-icon {
    font-size: 2rem;
    flex-shrink: 0;
  }

  @media (max-width: 520px) {
    .hero-brand-row {
      --hero-wordmark-h: 1.65rem;
    }

    .hero-brand-icon {
      font-size: 1.5rem;
    }
  }

  .section-heading {
    align-items: center;
    display: inline-flex;
    gap: 0.45rem;
  }

  .section-body {
    margin-top: 0.85rem;
  }

  .description-text {
    margin-top: 0.75rem;
    line-height: 1.55;
  }

  .status-panel {
    padding: 0.85rem 1rem;
  }

  .download-box {
    display: flex;
    flex-direction: column;
    gap: 0.65rem;
  }

  .major-update-panel {
    border: 1px solid rgba(245, 158, 11, 0.55);
    margin-top: 0.75rem;
  }

  .attribution-list,
  .changelog-list {
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
  }

  .attribution-row {
    align-items: center;
    display: flex;
    flex-wrap: wrap;
    gap: 0.75rem;
    padding: 0.85rem 1rem;
  }

  .release-summary {
    cursor: pointer;
    display: flex;
    align-items: center;
    gap: 0.55rem;
    padding: 0.75rem 1rem;
  }

  .release-body {
    padding: 0 1rem 0.9rem;
  }

  .release-body li {
    overflow-wrap: anywhere;
  }

  .readme-content {
    overflow-wrap: anywhere;
  }

  .readme-content :global(img) {
    max-inline-size: 100%;
    block-size: auto;
  }

  .readme-content :global(pre) {
    overflow-x: auto;
    padding: 0.75rem;
    border-radius: 0.5rem;
    background: var(--surface-container-highest);
  }

  .min-zero {
    min-width: 0;
  }

  .muted {
    opacity: 0.78;
  }
</style>
