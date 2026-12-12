<template>
  <div
    class="app-banner"
    :class="{ 'app-banner--in-bar': inBar }"
    :data-tid="inBar ? 'app-banner-bar' : 'app-banner'"
    aria-hidden="true"
  >
    <span
      class="app-banner__art"
      :style="artStyle"
    />
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import contour from '@/assets/banner-contour.svg'

/**
 * The banner behind the top bar on every page (storyboard v3 frames 2.8 and 2.9): hanging contours across the top,
 * edge to edge, fading into the page. The drawing is `src/assets/banner-contour.svg`, used as a mask over the page's
 * own text colour: no colours of its own, nothing in front of it moves or gets harder to read, and it does not animate
 * (so there is no motion to reduce). The bar paints the page colour, so it holds a copy of the drawing (`in-bar`) that
 * lines up with the one at the top of the page at scroll 0.
 */
@Component({})
export default class AppBanner extends Vue {
  /** The copy inside the top bar: the same drawing, so the banner runs on unbroken behind the bar. */
  @Prop({ type: Boolean })
  readonly inBar!: boolean

  readonly art = `url(${contour})`

  get artStyle (): Record<string, string> {
    return { maskImage: this.art, webkitMaskImage: this.art }
  }
}
</script>

<style lang="scss" scoped>
  .app-banner {
    // At the top of the page, not of the window: it scrolls away with the page top (the bar keeps its own copy).
    position: absolute;
    top: 0;
    right: 0;
    left: 0;
    z-index: 0;
    height: 220px;
    overflow: hidden;
    pointer-events: none;
    // The art fades out well before the content below it.
    mask-image: linear-gradient(to bottom, #000 0%, #000 35%, transparent 100%);
    -webkit-mask-image: linear-gradient(to bottom, #000 0%, #000 35%, transparent 100%);
  }

  // Inside the bar: the top of the same drawing, behind the bar's own items, cut off by the bar.
  .app-banner--in-bar {
    position: absolute;
    z-index: -1;
    height: 100%;
    mask-image: none;
    -webkit-mask-image: none;
  }

  .app-banner__art {
    display: block;
    width: 100%;
    height: 220px;
    background: var(--m3d-text);
    // At most 0.12: over the page colour that keeps the muted text (#98989d) at 4.5:1 or better where the banner shows through.
    opacity: 0.12;

    // Light page: the drawing is white strokes, which can only lighten the page, so the muted text (#6e6e73, 4.54:1 on
    // #f2f2f7) never gets less contrast than it has without the banner. (Dark ink at 0.04 gave 4.19:1.)
    .theme--light & {
      background: #fff;
      opacity: 0.7;
    }
    mask-repeat: no-repeat;
    mask-position: center top;
    mask-size: cover;
    -webkit-mask-repeat: no-repeat;
    -webkit-mask-position: center top;
    -webkit-mask-size: cover;
  }

  @media (max-width: 599px) {
    .app-banner:not(.app-banner--in-bar) { height: 150px; }
    .app-banner__art { height: 150px; }
  }
</style>
