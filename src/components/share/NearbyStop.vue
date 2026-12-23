<template>
  <div
    v-if="offered"
    class="nearby-stop"
    data-tid="nearby-stop"
  >
    <stop-menu
      :name-of="printerName"
      data-tid="nearby-stop-button"
      @stop="stop"
    />
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue, Watch } from 'vue-property-decorator'
import { nearbyStopOffered } from '@/services/recovery/nearby-stop'
import StopMenu from '@/components/layout/StopMenu.vue'
import { emergencyStop, stopName } from '@/services/control/emergency-stop'

/**
 * The emergency stop, in a three-dot menu (KAN-13126), beside "You don't have access to this printer" (KAN-12442). Shown only when the printer says a
 * nearby stop is on offer to someone with no access; hidden while that is unknown and on any failure. What became of the
 * stop is in the notice every stop has (StopNotice), and each press is sent at once.
 */
@Component({ components: { StopMenu } })
export default class NearbyStop extends Vue {
  @Prop({ type: String, required: true }) readonly apiUrl!: string

  @Prop({ type: String, default: null }) readonly printerId!: string | null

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

  printerName (): string {
    return stopName(this.$store.getters?.['config/getDisplayName'] as string | undefined)
  }

  stop () {
    // Not the printer Control has open: this one refused it, so no connection or sign-in of the page's is used.
    const name = this.printerName()
    return emergencyStop(this, { id: this.printerId, apiUrl: this.apiUrl, name, store: null })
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
