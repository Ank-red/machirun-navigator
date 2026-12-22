<!-- Machirun Navigator ブランドロゴテキスト（CSS mask-image によるテーマ追従・上下余白トリミング描画） -->
<script lang="ts">
  const wordmarkUrl = `url("${import.meta.env.BASE_URL}Machirun_Navigator.svg")`;

  let {
    height = "1.625rem",
    alt = "Machirun Navigator",
  }: {
    /** ロゴの実効高さ CSS 値（既定: `"1.625rem"` ≈ 26px） */
    height?: string;
    /** スクリーンリーダー向け代替テキスト（既定: `"Machirun Navigator"`） */
    alt?: string;
  } = $props();
</script>

<span
  class="brand-wordmark"
  style={`--wordmark-h: ${height}; --wordmark-url: ${wordmarkUrl};`}
  role="img"
  aria-label={alt}
>
  <span class="brand-wordmark-mask" aria-hidden="true"></span>
</span>

<style>
  /* viewBox="0 0 1500 500" のうち実描画域（x: 40..1460, y: 155..345）へトリミングして中央揃えする */
  .brand-wordmark {
    position: relative;
    display: inline-block;
    flex-shrink: 1;
    min-inline-size: 0;
    block-size: var(--wordmark-h, 1.625rem);
    aspect-ratio: 1420 / 190;
    max-inline-size: 100%;
    overflow: hidden;
    vertical-align: middle;
  }

  .brand-wordmark-mask {
    position: absolute;
    inline-size: calc(100% * 1500 / 1420);
    block-size: calc(100% * 500 / 190);
    inset-inline-start: 50%;
    inset-block-start: 50%;
    transform: translate(-50%, -50%);
    background-color: #00497d;
    -webkit-mask-image: var(--wordmark-url);
    -webkit-mask-position: center;
    -webkit-mask-repeat: no-repeat;
    -webkit-mask-size: contain;
    mask-image: var(--wordmark-url);
    mask-position: center;
    mask-repeat: no-repeat;
    mask-size: contain;
  }

  :global(body.dark) .brand-wordmark-mask {
    background-color: var(--primary);
  }
</style>
