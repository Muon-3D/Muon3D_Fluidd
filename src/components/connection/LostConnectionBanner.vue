<template>
  <div
    class="lost-connection"
    role="status"
    data-tid="lost-connection"
  >
    <frame-icon
      name="info"
      class="lost-connection__icon"
    />
    <span data-tid="lost-connection-text">{{ text }}<span
      v-if="secondsLeft !== null"
      role="timer"
      aria-live="off"
    > {{ seconds }} s</span></span>
    <span class="lost-connection__order">{{ order }}</span>
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import FrameIcon from '@/components/ui/FrameIcon.vue'
import { ROUTE_LABEL, type ConnRoute } from './connection-rows'

/**
 * "Lost connection · reconnecting over Local network… 3 s" (2.16g, KAN-9364).
 * Draws what it is told: the route being retried, the seconds left and what
 * waits behind it. The countdown is the caller's to count; nothing here keeps time.
 */
@Component({ components: { FrameIcon } })
export default class LostConnectionBanner extends Vue {
  @Prop({ type: String, required: true }) readonly route!: ConnRoute
  /** Seconds before the next route is tried; null while it is not counting. */
  @Prop({ type: Number, default: null }) readonly secondsLeft!: number | null
  @Prop({ type: String, default: null }) readonly next!: ConnRoute | null
  @Prop({ type: String, default: null }) readonly then!: ConnRoute | null

  get text (): string {
    return `Lost connection · reconnecting over ${this.route === 'cloud' ? 'the cloud' : ROUTE_LABEL[this.route]}…`
  }

  get seconds (): number {
    return Math.max(0, Math.ceil(this.secondsLeft ?? 0))
  }

  /** For a screen reader only: the frame says it with the Next and Then badges. */
  get order (): string {
    const names = [this.next, this.then].filter((r): r is ConnRoute => !!r).map(r => ROUTE_LABEL[r])
    return names.length ? `Then ${names.join(', then ')}.` : ''
  }
}
</script>

<style lang="scss" scoped>
.lost-connection {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border-radius: var(--m3d-radius-sm);
  background: color-mix(in srgb, var(--m3d-warning) 16%, transparent);
  color: var(--m3d-text);
  font-size: 12.5px;
  font-weight: 500;

  &__icon {
    flex: none;
    width: 14px;
    height: 14px;
    color: var(--m3d-warning);
  }

  &__order {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }
}
</style>
