<template>
  <div
    class="fbanner"
    data-tid="found-banner"
  >
    <frame-icon
      name="radar"
      class="fbanner__icon"
    />
    <div class="fbanner__text">
      <div class="fbanner__title">
        Looking for M1 printers on this network…
      </div>
      <div
        class="fbanner__detail"
        data-tid="found-banner-count"
        role="status"
        aria-live="polite"
      >
        {{ count === 1 ? '1 answered so far' : `${count} answered so far` }}. Printers appear here as they answer.
      </div>
    </div>
    <span
      class="fbanner__time"
      aria-hidden="true"
      data-tid="found-banner-time"
    >{{ network ? `${network} · ` : 'On this network · ' }}{{ elapsed }} s</span>
    <button
      type="button"
      class="fbanner__button"
      data-tid="found-banner-address"
      @click="$emit('address')"
    >
      Add by address
    </button>
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'

/**
 * Frame 2.14, Found over Wi-Fi: while Control listens on this network the
 * banner says so and counts the printers that have answered. Nothing to type
 * and no account. The seconds are this device's own clock since the search
 * began.
 */
@Component
export default class FoundBanner extends Vue {
  /** How many printers have answered so far. */
  @Prop({ type: Number, default: 0 })
  readonly count!: number

  /** The network being searched, when it is known. */
  @Prop({ type: String, default: '' })
  readonly network!: string

  /** When this search began (epoch ms). */
  @Prop({ type: Number, default: () => Date.now() })
  readonly since!: number

  now = Date.now()
  timer = 0

  get elapsed () {
    return Math.max(0, Math.floor((this.now - this.since) / 1000))
  }

  mounted () {
    this.timer = window.setInterval(() => { this.now = Date.now() }, 1000)
  }

  beforeDestroy () {
    window.clearInterval(this.timer)
  }
}
</script>

<style scoped>
.fbanner {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px 14px;
  margin: 0 24px 16px;
  padding: 0;
}

.fbanner__icon { flex: none; width: 32px; height: 32px; color: var(--m3d-accent); }
.fbanner__text { flex: 1; min-width: 200px; }
.fbanner__title { font-size: 14px; font-weight: 600; }

.fbanner__detail {
  color: var(--m3d-text-muted);
  font-size: 13px;
}

.fbanner__time {
  color: var(--m3d-text-muted);
  font-family: var(--m3d-font-mono);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}

.fbanner__button {
  min-height: 36px;
  padding: 0 14px;
  border-radius: var(--m3d-radius-pill);
  background: var(--m3d-surface-2);
  color: var(--m3d-text);
  font-size: 13px;
  font-weight: 600;
}

.fbanner__button:hover { background: var(--m3d-fill); }
.fbanner__button:focus-visible { outline: 3px solid var(--m3d-focus-ring); outline-offset: 2px; }

@media (max-width: 599px) {
  .fbanner { margin: 0 12px 14px; }
}
</style>
