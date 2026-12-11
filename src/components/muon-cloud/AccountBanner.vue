<template>
  <div
    class="acct-banner"
    data-tid="menu-banner"
    aria-hidden="true"
  >
    <img
      v-if="stillUrl && !stillBroken"
      class="acct-banner__still"
      data-tid="menu-banner-still"
      :src="stillUrl"
      alt=""
      decoding="async"
      @error="stillBroken = true"
    >
    <div
      ref="host"
      class="acct-banner__scene"
    />
  </div>
</template>

<script lang="ts">
import { Component, Vue } from 'vue-property-decorator'
import { bannerStillUrl, mountBannerScene, registerScenesOnce } from '@/services/scenes/banner-scene'

/**
 * The hanging contours across the top of the account menu's header card (frames 2.8 and 2.9): the same scene
 * as the page banner, in the card's own box (the parent sets the size), following the theme. The menu mounts
 * when it opens, so the still shows at once and the live scene follows when it has loaded.
 */
@Component
export default class AccountBanner extends Vue {
  stillBroken = false

  get stillUrl (): string {
    return bannerStillUrl(!!this.$store.state.config.uiSettings.theme.isDark)
  }

  mounted () {
    registerScenesOnce().then(() => mountBannerScene(this.$refs.host as HTMLElement | undefined, 'acct-banner__live')).catch(() => { /* keep the still */ })
  }
}
</script>

<style lang="scss">
  .acct-banner {
    position: relative;
    flex: none;
    width: 100%;
    height: 100%;
    overflow: hidden;
    pointer-events: none;
    background: var(--m3d-surface-2);
  }

  .acct-banner__still,
  .acct-banner__scene {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }

  .acct-banner__still {
    object-fit: cover;
    object-position: 50% 0;
  }

  .acct-banner__live {
    display: block;
    width: 100%;
    height: 100%;
    opacity: 0;
  }

  .acct-banner__live[data-state='live'],
  .acct-banner__live[data-state='reduced'] {
    opacity: 1;
    transition: opacity 200ms var(--m3d-ease-standard, ease);
  }

  @media (prefers-reduced-motion: reduce) {
    .acct-banner__live[data-state='live'],
    .acct-banner__live[data-state='reduced'] {
      transition: none;
    }
  }
</style>
