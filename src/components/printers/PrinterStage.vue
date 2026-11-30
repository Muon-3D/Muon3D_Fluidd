<template>
  <div
    class="printer-stage"
    :class="{ 'printer-stage--off': state === 'offline', 'printer-stage--live': live }"
    :style="height ? { height: `${height}px` } : undefined"
  >
    <img
      v-if="frame"
      :src="frame.src"
      alt=""
      fetchpriority="high"
      class="printer-stage__m1 printer-stage__frame"
      data-tid="m1-frame-one"
    >
    <img
      v-else
      :src="src"
      alt=""
      fetchpriority="high"
      class="printer-stage__m1"
    >
    <slot />
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import idle from '@/assets/m1/m1-idle.jpg'
import printing from '@/assets/m1/m1-printing.jpg'
import offline from '@/assets/m1/m1-offline.jpg'
import type { ThumbState } from '@/components/ui/PrinterThumb.vue'
import { frameOneFor, type FrameOne } from '@/services/m1-3d/frame-one'

/**
 * The whole M1 on the light stage the app shows it on, never cropped:
 * idle, printing (a part on the plate) or offline (dimmed).
 */
@Component({})
export default class PrinterStage extends Vue {
  @Prop({ type: String, default: 'idle' })
  readonly state!: ThumbState

  @Prop({ type: Number })
  readonly height?: number

  /**
   * Where the live M1 draws (the Overview's stage): the live scene's own
   * first frame (KAN-2126), the same camera, framing and model, so the swap
   * to the live M1 doesn't jump. Elsewhere the product shot.
   */
  @Prop({ type: Boolean, default: false })
  readonly live!: boolean

  /** The stage's size, for the render nearest its shape. */
  size = { width: 0, height: 0 }
  observer: ResizeObserver | null = null

  get frame (): FrameOne | null {
    if (!this.live) return null
    return frameOneFor(this.size.width, this.size.height, this.$vuetify?.theme?.dark === false ? 'light' : 'dark')
  }

  mounted () {
    if (!this.live || typeof ResizeObserver === 'undefined') return
    const el = this.$el as HTMLElement
    const measure = () => {
      if (el.clientWidth !== this.size.width || el.clientHeight !== this.size.height) this.size = { width: el.clientWidth, height: el.clientHeight }
    }
    measure()
    this.observer = new ResizeObserver(measure)
    this.observer.observe(el)
  }

  beforeDestroy () {
    this.observer?.disconnect()
  }

  get src (): string {
    if (this.state === 'printing') return printing
    if (this.state === 'offline') return offline
    return idle
  }
}
</script>

<style lang="scss" scoped>
  .printer-stage {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    border-radius: 18px;
    /* The product shot is on white and multiplied in, so its stage stays light in either theme; the live M1 draws its own. */
    background: radial-gradient(120% 90% at 50% 40%, #eceef0 0%, #d8dbdf 62%, #c4c8cd 100%);
  }

  .printer-stage--off {
    background: radial-gradient(120% 90% at 50% 40%, #d9d9dd 0%, #bdbdc3 70%, #a8a8af 100%);
  }

  .printer-stage__m1 {
    display: block;
    max-width: 92%;
    max-height: 92%;
    object-fit: contain;
    mix-blend-mode: multiply;
  }

  /* Where the live M1 draws: the theme's stage, as the scene's own backdrop is (viewer.ts stageBackdrop). */
  .printer-stage--live {
    background: radial-gradient(120% 90% at 50% 40%, var(--m3d-stage-hi, #eceef0) 0%, var(--m3d-stage-mid, #d8dbdf) 62%, var(--m3d-stage-lo, #c4c8cd) 100%);
  }

  /* The live scene's first frame: the whole stage, as the canvas draws it (its own backdrop included). */
  .printer-stage__frame {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    max-width: none;
    max-height: none;
    mix-blend-mode: normal;
  }

  .printer-stage--off .printer-stage__frame {
    filter: saturate(0.6) brightness(0.82);
  }
</style>
