<template>
  <span
    class="tone-pill"
    :class="`tone-pill--${tone}`"
  >
    <span
      v-if="dot"
      class="tone-pill__dot"
    />
    <slot />
  </span>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import type { TileTone } from '@/services/printers-page/model'

/** A state in a word, in its colour: Ready, 42%, Paused, Offline. */
@Component({})
export default class TonePill extends Vue {
  @Prop({ type: String, default: 'off' })
  readonly tone!: TileTone | 'heating'

  @Prop({ type: Boolean, default: true })
  readonly dot!: boolean
}
</script>

<style lang="scss" scoped>
  .tone-pill {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 6px;
    height: 24px;
    padding: 0 10px;
    border-radius: 999px;
    font-size: 12px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .tone-pill__dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: currentColor;
  }

  .tone-pill--heating { background: color-mix(in srgb, var(--m3d-state-heating) 16%, transparent); color: var(--m3d-state-heating); }
  .tone-pill--ok { background: color-mix(in srgb, var(--m3d-state-ready) 16%, transparent); color: var(--m3d-state-ready); }
  .tone-pill--run { background: var(--m3d-accent-soft); color: var(--m3d-state-printing); }
  .tone-pill--warn { background: color-mix(in srgb, var(--m3d-state-paused) 16%, transparent); color: var(--m3d-state-paused); }
  .tone-pill--err { background: color-mix(in srgb, var(--m3d-state-fault) 16%, transparent); color: var(--m3d-state-fault); }
  .tone-pill--off { background: var(--m3d-surface-2); color: var(--m3d-state-asleep); }
  .tone-pill--info { background: color-mix(in srgb, var(--m3d-state-new) 16%, transparent); color: var(--m3d-state-new); }
</style>
