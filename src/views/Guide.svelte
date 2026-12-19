<!-- ビルド時に安全注入された README.md を表示するガイド画面 -->
<script lang="ts">
  const readmeHtml = __APP_README_HTML__;
</script>

<article class="surface-container guide-card">
  <div class="guide-body">
    <!-- eslint-disable-next-line svelte/no-at-html-tags -->
    {@html readmeHtml}
  </div>
</article>

<style>
  .guide-card {
    max-inline-size: 860px;
    margin-inline: auto;
    padding: 1.25rem 1.5rem;
  }

  .guide-body :global(pre) {
    overflow-x: auto;
    padding: 0.75rem;
    border-radius: 0.5rem;
    background: var(--surface-container-highest);
  }

  .guide-body :global(code) {
    font-family: var(--font-mono);
  }
</style>
