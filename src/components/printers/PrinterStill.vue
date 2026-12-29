<template>
  <span
    class="printer-still"
    :class="[`printer-still--${size}`, { 'printer-still--offline': offline }]"
    :style="wrapperStyle"
  >
    <img
      class="printer-still__img"
      :src="src"
      alt=""
      :width="own[0]"
      :height="own[1]"
      decoding="async"
      :loading="eager ? 'eager' : 'lazy'"
    >
  </span>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'

export type PrinterStillSize = 'card' | 'row' | 'cut'

const DARK_SRC = new URL('../../assets/m1/m1-card-empty-dark.webp', import.meta.url).href
const LIGHT_SRC = new URL('../../assets/m1/m1-card-empty-light.webp', import.meta.url).href
const DARK_PRINTING_SRC = new URL('../../assets/m1/m1-card-dark.webp', import.meta.url).href
const LIGHT_PRINTING_SRC = new URL('../../assets/m1/m1-card-light.webp', import.meta.url).href
const CLEAR_SRC = new URL('../../assets/m1/m1-cutout.webp', import.meta.url).href
const SMALL_SRC = new URL('../../assets/m1/m1-thumb.webp', import.meta.url).href

/** The M1 where the live one isn't drawn: a picture of it, made from the live view (tools/m1-stage-stills.mjs). */
@Component({})
export default class PrinterStill extends Vue {
  @Prop({ type: String, default: 'card' })
  readonly size!: PrinterStillSize

  @Prop({ type: Boolean, default: false })
  readonly printing!: boolean

  @Prop({ type: Boolean, default: false })
  readonly offline!: boolean

  @Prop({ type: Boolean, default: false })
  readonly eager!: boolean

  /** The empty printer with nothing behind it, for a picture that stands on a card's own background. */
  @Prop({ type: Boolean, default: false })
  readonly clear!: boolean

  get isDark (): boolean {
    const theme = this.$store?.state?.config?.uiSettings?.theme
    return theme ? Boolean(theme.isDark) : true
  }

  get src (): string {
    if (this.clear) return CLEAR_SRC
    // In a row it is 44 pixels wide: nearer, and on the row's own background.
    if (this.size === 'row') return SMALL_SRC
    if (this.printing && !this.offline) return this.isDark ? DARK_PRINTING_SRC : LIGHT_PRINTING_SRC
    return this.isDark ? DARK_SRC : LIGHT_SRC
  }

  /** The picture's own size. */
  get own (): [number, number] {
    if (this.clear) return [480, 597]
    return this.size === 'row' ? [192, 192] : [1000, 800]
  }

  get wrapperStyle (): Record<string, string> {
    const style: Record<string, string> = {}
    if (this.size === 'cut') {
      style.width = '140px'
      style.height = '112px'
    }
    if (this.offline) {
      style.opacity = '0.35'
    }
    return style
  }
}
</script>

<style lang="scss" scoped>
  .printer-still {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
  }

  .printer-still--card {
    display: flex;
    width: 100%;
    height: 100%;
  }

  .printer-still--row {
    width: var(--still-w, 44px);
    height: calc(var(--still-w, 44px) * 0.8);
  }

  .printer-still--cut {
    width: 140px;
    height: 112px;
  }

  .printer-still--offline {
    opacity: 0.35;
  }

  .printer-still__img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: contain;
    object-position: center;
  }
</style>
