<template>
  <div
    v-if="offered"
    class="nearby-stop"
    data-tid="nearby-stop"
  >
    <button
      type="button"
      class="cbtn cbtn--danger"
      v-stop-press="aim"
      data-tid="nearby-stop-button"
    >
      Emergency stop
    </button>
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue, Watch } from 'vue-property-decorator'
import { nearbyStopOffered } from '@/services/recovery/nearby-stop'
import { emergencyStop, stopName } from '@/services/control/emergency-stop'
import stopPress from '@/directives/stop-press'

/**
 * The emergency stop beside "You don't have access to this printer" (KAN-12442). Shown only when the printer says a
 * nearby stop is on offer to someone with no access; hidden while that is unknown and on any failure. What became of the
 * stop is in the notice every stop has (StopNotice), and each press is sent at once.
 */
@Component({ directives: { stopPress } })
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

  aim () {
    // Not the printer Control has open: this one refused it, so no connection or sign-in of the page's is used.
    const name = stopName(this.$store.getters?.['config/getDisplayName'] as string | undefined)
    const target = { id: this.printerId, apiUrl: this.apiUrl, name, store: null }
    return () => emergencyStop(this, target)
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
