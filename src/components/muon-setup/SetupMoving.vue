<template>
  <!-- Set-up never starts a calibration: the printer does, at its screen. This says how it can be stopped from here. -->
  <div
    class="setup-moving"
    role="status"
    data-tid="setup-moving"
  >
    <p>{{ $t('app.muon.setup.moving.line') }} <span>{{ $t(`app.muon.setup.moving.${how}`) }}</span></p>
    <button
      v-if="canOpen"
      type="button"
      data-tid="setup-moving-open"
      @click="$emit('open')"
    >
      {{ $t('app.muon.setup.moving.open') }}
    </button>
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'

@Component({})
export default class SetupMoving extends Vue {
  /** There is a page of this printer to open from here, and the printer answers. */
  @Prop({ type: Boolean })
  readonly canOpen?: boolean

  /** Ctrl+Shift+E reaches this printer now. */
  @Prop({ type: Boolean })
  readonly keyOpen?: boolean

  /** Nothing proves that the page opens (it can ask who signs in), so the key and the power are named beside it. */
  @Prop({ type: Boolean })
  readonly keyToo?: boolean

  /** A mouse or trackpad as the main pointer: there is a keyboard with it. A phone or tablet is not told of a key. */
  private keyboard = window.matchMedia?.('(hover: hover) and (pointer: fine)').matches ?? false

  get how (): 'open_page' | 'open_page_or_key' | 'open_page_or_power' | 'key' | 'hand' {
    const key = this.keyOpen && this.keyboard
    if (this.canOpen && this.keyToo) return key ? 'open_page_or_key' : 'open_page_or_power'
    if (this.canOpen) return 'open_page'
    return key ? 'key' : 'hand'
  }
}
</script>

<style lang="scss" scoped>
.setup-moving {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  margin-bottom: 16px;
  padding: 12px 16px;
  border: 1px solid var(--m3d-border);
  border-radius: var(--m3d-radius-md);
  background: var(--m3d-surface);
  color: var(--m3d-text);

  p { flex: 1 1 240px; margin: 0; }
}
@media (max-height: 460px) and (orientation: landscape) {
  p { display: flex; flex-direction: column; }
  span { order: -1; }
}
</style>
