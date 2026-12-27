<template>
  <div
    class="stage-still"
    :class="{ 'stage-still--pale': state === 'offline' }"
  >
    <div class="stage-still__room">
      <img
        :src="src"
        alt=""
        width="2200"
        height="1126"
        fetchpriority="high"
        class="stage-still__m1"
        :style="{ height, left: `${50 - shift * 100}%` }"
      >
    </div>
    <slot />
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import type { ThumbState } from '@/components/ui/PrinterThumb.vue'
import { stillHeight, stillPicture } from '@/services/m1-3d/look/still'

/**
 * The Overview's stage before the live M1 draws on it, and where it can't: the same machine in the same light, seen from the
 * same place and as large, so the live one fades in where it stands. It is one fixed picture and says nothing about the
 * printer: no print, no filament's colour, an empty screen. Offline it is pale. tools/m1-stage-stills.mjs makes the pictures.
 */
@Component({})
export default class StageStill extends Vue {
  @Prop({ type: String, default: 'idle' })
  readonly state!: ThumbState

  /** So much of the stage's width it stands further left, for what else is shown there. */
  @Prop({ type: Number, default: 0 })
  readonly shift!: number

  /** Something hangs from the plate, or is about to: the live view then looks from lower down. */
  get low (): boolean {
    return this.state === 'printing'
  }

  get src (): string {
    return stillPicture(this.$vuetify.theme.dark, this.low)
  }

  get height (): string {
    return stillHeight(this.low)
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

  /* What the picture is measured by; its own box, for the stage's other parts are not to be held in one. */
  .stage-still__room {
    position: absolute;
    inset: 0;
    overflow: hidden;
    border-radius: inherit;
    container-type: size;
  }

  /* As high as still.ts says, and its middle on the stage's. It is wider than the stage: there is only room at its sides. */
  .stage-still__m1 {
    position: absolute;
    top: 50%;
    display: block;
    width: auto;
    max-width: none;
    transform: translate(-50%, -50%);
  }

  .stage-still--pale .stage-still__m1 {
    filter: saturate(0.12) opacity(0.6);
  }
</style>
