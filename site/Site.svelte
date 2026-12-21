<!-- 公式ダウンロード＆使い方ガイドページ -->
<script lang="ts">
  import { onMount } from "svelte";
  import {
    formatAssetSize,
    formatReleaseDate,
  } from "../src/core/siteReleases.ts";
  import { SiteReleaseState } from "../src/states/siteReleaseState.svelte.ts";

  const site = new SiteReleaseState();

  onMount(() => {
    site.mount();
  });
</script>

<div class="site-shell">
  <header class="site-header surface-container">
    <div class="site-header-inner">
      <div class="brand-group">
        <img
          src="./icon.svg"
          alt="Machirun Navigator アイコン"
          class="brand-icon"
          width="32"
          height="32"
        />
        <div class="brand-titles">
          <span class="bold">{site.appTitle}</span>
          <span class="chip tiny border no-margin">v{site.appVersion}</span>
        </div>
      </div>

      <div class="header-actions">
        <a class="button border small" href="/">
          <i>map</i>
          <span>Web 版マップを開く</span>
        </a>
        <a
          class="button border small"
          href={site.passengerPortalUrl}
          target="_blank"
          rel="noopener noreferrer"
        >
          <i>directions_bus</i>
          <span>Machirun ポータル</span>
        </a>
        <button
          type="button"
          class="border circle small"
          aria-label="カラーモード切替"
          onclick={() => site.toggleColorMode()}
        >
          <i>{site.colorMode === "dark" ? "light_mode" : "dark_mode"}</i>
        </button>
      </div>
    </div>
  </header>

  <main class="site-main">
    <article class="border round hero-card surface-container-low">
      <div class="hero-content">
        <div class="hero-badges">
          <span class="chip small primary bold no-margin">
            <i>desktop_windows</i>
            <span>Windows / Linux 対応</span>
          </span>
          <span class="chip small border no-margin">
            <i>route</i>
            <span>クラウド地図・経路探索</span>
          </span>
          <span class="chip small border no-margin">
            <i>sensors</i>
            <span>VRChat OSC 連携</span>
          </span>
          <span class="chip small border no-margin">{site.appLicense}</span>
        </div>

        <h1 class="hero-title no-margin">{site.appTitle}</h1>
        <p class="muted no-margin">{site.appDescription}</p>

        <div class="hero-links">
          <a class="button border" href="/">
            <i>map</i>
            <span>Web 版マップを開く</span>
          </a>
          <a
            class="button primary"
            href={site.releasesPageUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            <i>download</i>
            <span>GitHub Releases を開く</span>
          </a>
          <a
            class="button border"
            href={site.repositoryUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            <i>code</i>
            <span>ソースコード (GitHub)</span>
          </a>
        </div>
      </div>
    </article>

    <div class="section-tabs" role="tablist" aria-label="セクション切替">
      <button
        type="button"
        role="tab"
        aria-selected={site.activeSection === "download"}
        class={[
          "tab-btn",
          site.activeSection === "download" ? "primary" : "border",
        ]}
        onclick={() => site.selectSection("download")}
      >
        <i>download</i>
        <span>ダウンロード</span>
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={site.activeSection === "guide"}
        class={[
          "tab-btn",
          site.activeSection === "guide" ? "primary" : "border",
        ]}
        onclick={() => site.selectSection("guide")}
      >
        <i>menu_book</i>
        <span>使い方ガイド</span>
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={site.activeSection === "spec"}
        class={[
          "tab-btn",
          site.activeSection === "spec" ? "primary" : "border",
        ]}
        onclick={() => site.selectSection("spec")}
      >
        <i>history</i>
        <span>仕様・変更履歴</span>
      </button>
    </div>

    {#if site.activeSection === "download"}
      <div class="panel-stack">
        <article class="border round site-card">
          <div class="card-header-row">
            <h2 class="section-heading no-margin">
              <i>install_desktop</i>
              <span>最新インストーラのダウンロード</span>
            </h2>
            <div
              class="channel-switch"
              role="group"
              aria-label="チャンネル切替"
            >
              <button
                type="button"
                class={[
                  "small",
                  site.selectedChannel === "stable" ? "primary" : "border",
                ]}
                onclick={() => site.selectChannel("stable")}
              >
                安定版
              </button>
              <button
                type="button"
                class={[
                  "small",
                  site.selectedChannel === "pre-release" ? "primary" : "border",
                ]}
                onclick={() => site.selectChannel("pre-release")}
              >
                プレリリース
              </button>
            </div>
          </div>

          <div class="section-body">
            {#if site.isLoading}
              <div class="status-box fill round loading-row">
                <progress class="circle small"></progress>
                <span class="small-text muted"
                  >リリース情報を取得しています...</span
                >
              </div>
            {:else if site.errorMessage}
              <div class="status-box fill round">
                <p class="small-text muted">{site.errorMessage}</p>
                <div class="fallback-actions">
                  <a
                    class="button primary small"
                    href={site.releasesPageUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <i>open_in_new</i>
                    <span>GitHub Releases から取得</span>
                  </a>
                </div>
              </div>
            {:else if site.activeRelease}
              <div class="release-meta-bar fill round">
                <div class="release-meta-main">
                  <span class="chip small primary bold"
                    >{site.activeRelease.tagName}</span
                  >
                  {#if site.activeRelease.publishedAt}
                    <span class="small-text muted">
                      公開日: {formatReleaseDate(
                        site.activeRelease.publishedAt,
                      )}
                    </span>
                  {/if}
                </div>
                <a
                  class="button border small"
                  href={site.activeRelease.htmlUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <i>open_in_new</i>
                  <span>リリースページ</span>
                </a>
              </div>

              {#if site.activeRelease.installers.length > 0}
                <div class="installer-grid">
                  {#each site.activeRelease.installers as asset (asset.name)}
                    <a
                      class="installer-card surface-container-low border round"
                      href={asset.downloadUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <div class="installer-top">
                        <i class="primary-text">{asset.icon}</i>
                        <div>
                          <div class="bold">{asset.platformLabel}</div>
                          <div class="small-text muted">{asset.hint}</div>
                        </div>
                      </div>
                      <div class="installer-footer">
                        <code class="installer-file">{asset.name}</code>
                        {#if asset.sizeBytes > 0}
                          <span class="chip tiny border"
                            >{formatAssetSize(asset.sizeBytes)}</span
                          >
                        {/if}
                      </div>
                    </a>
                  {/each}
                </div>
              {/if}

              {#if site.activeRelease.body}
                <details class="fill round section-body">
                  <summary class="details-summary small-text bold">
                    {site.activeRelease.tagName} のリリースノートを見る
                  </summary>
                  <pre class="release-notes-pre small-text">{site.activeRelease
                      .body}</pre>
                </details>
              {/if}
            {:else}
              <div class="status-box fill round small-text muted">
                選択中のチャンネルには公開済みのリリースがありません。
              </div>
            {/if}
          </div>
        </article>

        <article class="border round site-card">
          <h2 class="section-heading no-margin">
            <i>checklist</i>
            <span>主な特徴</span>
          </h2>
          <div class="env-grid">
            <div class="env-item fill round">
              <div class="bold env-title">
                <i>layers</i>
                <span>統合地図キャンバス</span>
              </div>
              <p class="small-text muted no-margin">
                GeoJSON レイヤー・Web Mercator XYZ
                タイル・オルソ画像位置調整を単一アプリで操作できます。
              </p>
            </div>
            <div class="env-item fill round">
              <div class="bold env-title">
                <i>route</i>
                <span>道路経路探索</span>
              </div>
              <p class="small-text muted no-margin">
                道路・路線データから経路を探索し、右左折案内と残り距離を確認できます。
              </p>
            </div>
            <div class="env-item fill round">
              <div class="bold env-title">
                <i>lock</i>
                <span>ローカル限定・安全設計</span>
              </div>
              <p class="small-text muted no-margin">
                VRChat OSC 受信はループバック専用、移動ログ収集は既定オフの任意
                E2EE 封筒方式です。
              </p>
            </div>
          </div>
        </article>
      </div>
    {:else if site.activeSection === "guide"}
      <article class="border round site-card">
        <h2 class="section-heading no-margin">
          <i>menu_book</i>
          <span>使い方ガイド</span>
        </h2>
        {#if site.guideTocItems.length > 0}
          <nav class="toc-bar" aria-label="ガイド目次">
            {#each site.guideTocItems as item (item.id)}
              <a class="chip small border no-margin" href={`#${item.id}`}>
                {item.text}
              </a>
            {/each}
          </nav>
        {/if}
        <div class="section-body readme-content">
          <!-- eslint-disable-next-line svelte/no-at-html-tags -->
          {@html site.readmeHtml}
        </div>
      </article>
    {:else}
      <article class="border round site-card">
        <h2 class="section-heading no-margin">
          <i>history</i>
          <span>変更履歴</span>
        </h2>
        <div class="section-body changelog-list">
          {#if site.changelogSections.length === 0}
            <p class="small-text muted">表示可能な変更履歴がありません。</p>
          {:else}
            {#each site.changelogSections as sec, idx (`${sec.version}-${idx}`)}
              <details class="fill round" open={idx === 0}>
                <summary class="details-summary">
                  <span class="chip small primary bold">{sec.version}</span>
                  {#if sec.date}
                    <span class="small-text muted">{sec.date}</span>
                  {/if}
                </summary>
                <div class="section-body" style="padding: 0 1rem 1rem;">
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
          {/if}
        </div>
      </article>
    {/if}
  </main>

  <footer class="site-footer surface-container-low">
    <div class="site-footer-inner">
      <div>
        <div class="bold">{site.appTitle} ({site.appLicense})</div>
        <div class="small-text muted">
          Copyleft 🄯 ANKRED All Rights Reversed.
        </div>
      </div>
      <nav class="footer-links" aria-label="関連リンク">
        <a
          href={site.releasesPageUrl}
          target="_blank"
          rel="noopener noreferrer"
          class="footer-link"
        >
          <i>download</i>
          <span>Releases</span>
        </a>
        <a
          href={site.repositoryUrl}
          target="_blank"
          rel="noopener noreferrer"
          class="footer-link"
        >
          <i>code</i>
          <span>GitHub</span>
        </a>
        <a
          href={site.issuesUrl}
          target="_blank"
          rel="noopener noreferrer"
          class="footer-link"
        >
          <i>bug_report</i>
          <span>Issues</span>
        </a>
      </nav>
    </div>
  </footer>
</div>
