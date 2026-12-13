<template>
  <div
    class="control-banner"
    data-tid="control-banner"
    aria-hidden="true"
  >
    <img
      v-if="armed && stillUrl && !stillBroken"
      class="control-banner__still"
      data-tid="control-banner-still"
      :src="stillUrl"
      alt=""
      decoding="async"
      @error="stillBroken = true"
    >
    <div
      ref="host"
      class="control-banner__scene"
    />
  </div>
</template>

<script lang="ts">
import { Component, Vue } from 'vue-property-decorator'
import { bannerStillUrl, mountBannerScene, registerScenesOnce } from '@/services/scenes/banner-scene'

/**
 * The hanging contours on Control pages with a banner extend behind the bar
 * and fade into the page (KAN-9889). Nothing is fetched until the page is idle (the still,
 * then the live scene), so first paint does not wait for it; the banner's box
 * is reserved from the start, so nothing moves when it arrives.
 * The scene itself holds still under reduced motion.
 */
@Component
export default class ControlBanner extends Vue {
  armed = false
  stillBroken = false
  private idleHandle: number | undefined
  private idleIsCallback = false

  get dark (): boolean {
    return !!this.$store.state.config.uiSettings.theme.isDark
  }

  get stillUrl (): string {
    return bannerStillUrl(this.dark)
  }

  mounted () {
    const arm = () => {
      this.armed = true
      registerScenesOnce().then(() => this.mountScene()).catch(() => { /* keep the still */ })
    }
    if (typeof window.requestIdleCallback === 'function') {
      this.idleIsCallback = true
      this.idleHandle = window.requestIdleCallback(arm, { timeout: 2000 })
    } else {
      this.idleHandle = window.setTimeout(arm, 250)
    }
  }

  beforeDestroy () {
    if (this.idleHandle === undefined) return
    if (this.idleIsCallback) window.cancelIdleCallback(this.idleHandle)
    else window.clearTimeout(this.idleHandle)
  }

  mountScene () {
    mountBannerScene(this.$refs.host as HTMLElement | undefined, 'control-banner__live')
  }
}
</script>

<style lang="scss" scoped>
.control-banner {
  position: relative;
  width: 100%;
  // Fill the space behind the fixed bar and keep the banner's lower edge in place.
  height: calc(var(--muon-banner-height, 96px) + var(--muon-banner-overlap, 0px));
  margin-top: calc(-1 * var(--muon-banner-overlap, 0px));
  overflow: hidden;
  pointer-events: none;
  background: var(--m3d-bg);
}

// The banner dissolves into the page below it.
.control-banner::after {
  content: '';
  position: absolute;
  inset: auto 0 0;
  z-index: 1;
  height: 32px;
  background: linear-gradient(to bottom, transparent, var(--m3d-bg));
}

.control-banner__still,
.control-banner__scene {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}

.control-banner__still {
  object-fit: cover;
  object-position: 50% 0;
}

.control-banner__scene :deep(.control-banner__live) {
  display: block;
  width: 100%;
  height: 100%;
  opacity: 0;
}

.control-banner__scene :deep(.control-banner__live[data-state='live']),
.control-banner__scene :deep(.control-banner__live[data-state='reduced']) {
  opacity: 1;
  transition: opacity 200ms var(--m3d-ease-standard, ease);
}

@media (prefers-reduced-motion: reduce) {
  .control-banner__scene :deep(.control-banner__live[data-state='live']),
  .control-banner__scene :deep(.control-banner__live[data-state='reduced']) {
    transition: none;
  }
}
</style>
