<template>
  <div
    class="stage-still"
    :class="{ 'stage-still--pale': state === 'offline' }"
  >
    <img
      :src="src"
      alt=""
      width="1340"
      height="1126"
      fetchpriority="high"
      class="stage-still__m1"
    >
    <slot />
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import type { ThumbState } from '@/components/ui/PrinterThumb.vue'

const DARK = new URL('../../assets/m1/m1-stage-dark.webp', import.meta.url).href
const LIGHT = new URL('../../assets/m1/m1-stage-light.webp', import.meta.url).href
const DARK_LOW = new URL('../../assets/m1/m1-stage-print-dark.webp', import.meta.url).href
const LIGHT_LOW = new URL('../../assets/m1/m1-stage-print-light.webp', import.meta.url).href

/**
 * The Overview's stage before the live M1 draws on it, and where it can't: the same machine in the same light, seen from the
 * same place, so the live one fades in where it stands. It is one fixed picture and says nothing about the printer: no
 * print, no filament's colour, a dark screen. Offline it is pale. tools/m1-stage-stills.mjs makes the pictures.
 */
@Component({})
export default class StageStill extends Vue {
  @Prop({ type: String, default: 'idle' })
  readonly state!: ThumbState

  get src (): string {
    const dark = this.$vuetify.theme.dark
    // While a print runs the live view looks from lower down.
    if (this.state === 'printing') return dark ? DARK_LOW : LIGHT_LOW
    return dark ? DARK : LIGHT
  }
}
</script>

<style lang="scss" scoped>
  .stage-still {
    position: relative;
    overflow: hidden;
    border-radius: 18px;
    background: var(--m3d-preview-bg);
  }

  /* Cropped at the edges, not squeezed: there is only room there. The live view fits the machine in the same way. */
  .stage-still__m1 {
    position: absolute;
    inset: 0;
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .stage-still--pale .stage-still__m1 {
    filter: saturate(0.12) opacity(0.6);
  }
</style>
