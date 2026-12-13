<template>
  <div
    class="scan-banner"
    data-tid="scan-banner"
  >
    <frame-icon
      name="radar"
      style="width:40px;height:40px;color:var(--m3d-accent)"
    />
    <div class="scan-banner__text">
      <b>Looking for M1 printers on this network…</b>
      <span>{{ sub }}</span>
    </div>
    <small
      v-if="detail"
      class="scan-banner__detail"
    >{{ detail }}</small>
    <button
      type="button"
      class="btn btn--sm scan-banner__address"
      data-tid="scan-banner-address"
      @click="$emit('address')"
    >
      Add by address
    </button>
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'

/**
 * Looking for printers (storyboard 2.14): shown on the Printers page while a
 * scan runs. Printers appear in the Found section as they answer; the count
 * here is how many have answered so far. Add by address opens the same
 * address dialog as the "Can't find your printer?" popup.
 */
@Component({})
export default class ScanBanner extends Vue {
  /** How many printers a scan has found so far. */
  @Prop({ type: Number, default: 0 })
  readonly count!: number

  /** The network being swept, for the mono detail line. */
  @Prop({ type: String, default: '' })
  readonly network!: string

  /** When the running scan started (ms); 0 when not known. */
  @Prop({ type: Number, default: 0 })
  readonly startedAt!: number

  now = Date.now()
  timer: number | undefined = undefined

  created () {
    this.now = Date.now()
    if (this.startedAt) {
      this.timer = window.setInterval(() => { this.now = Date.now() }, 1000)
    }
  }

  beforeDestroy () {
    window.clearInterval(this.timer)
  }

  get sub (): string {
    return `${this.count ? `${this.count} answered so far. ` : ''}Printers appear here as they answer.`
  }

  /** "192.168.1.x · 6 s": the network being swept and how long it has run. */
  get detail (): string {
    const seconds = this.startedAt ? Math.max(0, Math.floor((this.now - this.startedAt) / 1000)) : null
    const parts = [this.network || null, seconds === null ? null : `${seconds} s`].filter(Boolean)
    return parts.join(' · ')
  }
}
</script>

<style lang="scss" scoped>
  // Storyboard 2.14 `.v7a-scan`: 12/16 padding, 14 gap, 22 radius, radar left,
  // the mono detail pushed right ahead of the small Add by address button.
  .scan-banner {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 14px;
    padding: 12px 16px;
    border: 1px solid transparent;
    border-radius: 22px;
    color: var(--m3d-text);
  }

  .scan-banner__text {
    display: flex;
    flex: 1 1 240px;
    flex-direction: column;
    min-width: 0;

    b {
      font-size: 14px;
      font-weight: 600;
    }

    span {
      color: var(--m3d-text-muted);
      font-size: 13px;
    }
  }

  .scan-banner__detail {
    margin-left: auto;
    color: var(--m3d-text-muted);
    font: 500 11px "SF Mono", ui-monospace, Menlo, Consolas, monospace;
    letter-spacing: 0.04em;
  }

  .scan-banner__address {
    height: 34px;
    padding: 0 14px;
    border-radius: 999px;
    font-size: 13px;
    font-weight: 600;
  }
</style>
