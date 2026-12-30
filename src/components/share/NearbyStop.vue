<template>
  <div
    v-if="offered && !stopInBar"
    class="nearby-stop"
    data-tid="nearby-stop"
  >
    <stop-menu
      :name-of="printerName"
      :aim="aim"
      data-tid="nearby-stop-button"
    />
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue, Watch } from 'vue-property-decorator'
import { nearbyStopOffered } from '@/services/recovery/nearby-stop'
import StopMenu from '@/components/layout/StopMenu.vue'
import { emergencyStop, stopName, stopState } from '@/services/control/emergency-stop'
import { headerStopMode } from '@/services/control/header-stop-mode'
import { onLoadingPage } from '@/services/control/loading-page'
import { deferred } from '@/services/muon-cloud/deferred-open'
import { activeSlug } from '@/services/printer-pages'

/**
 * The emergency stop, in a three-dot menu (KAN-13126), beside "You don't have access to this printer" (KAN-12442). Only where the top bar has no stop, and when the printer says a
 * nearby stop is on offer to someone with no access; hidden while that is unknown and on any failure. What became of the
 * stop is in the notice every stop has (StopNotice), and each press is sent at once.
 */
@Component({ components: { StopMenu } })
export default class NearbyStop extends Vue {
  @Prop({ type: String, required: true }) readonly apiUrl!: string

  @Prop({ type: String, default: null }) readonly printerId!: string | null

  /** The id is only what the address said of itself: the stop goes by it, and it confirms nothing (KAN-14344). */
  @Prop({ type: Boolean, default: false }) readonly heard!: boolean

  offered = false
  private asked = 0

  @Watch('apiUrl', { immediate: true })
  async ask () {
    const mine = ++this.asked
    this.offered = false
    const offered = await nearbyStopOffered(this.apiUrl)
    if (mine === this.asked) this.offered = offered
  }

  beforeDestroy () {
    this.asked++
  }

  /** The top bar already has this printer's stop: one is enough (KAN-13215). */
  get stopInBar (): boolean {
    return headerStopMode(this.$route, {
      open: !!activeSlug() || !!deferred.printer,
      foreign: false,
      loading: onLoadingPage(),
      stopping: stopState.phase !== 'idle'
    }) !== 'none'
  }

  printerName (): string {
    return stopName(this.$store.getters?.['config/getDisplayName'] as string | undefined)
  }

  /** The printer of this screen as the button goes down. */
  aim () {
    // Not the printer Control has open: this one refused it, so no connection or sign-in of the page's is used.
    const name = this.printerName()
    const target = { id: this.printerId, apiUrl: this.apiUrl, name, store: null, ...(this.heard ? { heard: true as const } : {}) }
    return Object.assign(() => emergencyStop(this, target), { printer: name })
  }
}
</script>

<style lang="scss" scoped>
  .nearby-stop {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
  }
</style>
