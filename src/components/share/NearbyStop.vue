<template>
  <div
    v-if="offered"
    class="nearby-stop"
    data-tid="nearby-stop"
  >
    <button
      type="button"
      class="cbtn cbtn--danger"
      data-tid="nearby-stop-button"
      :disabled="busy"
      @click="stop"
    >
      Emergency stop
    </button>
    <p
      v-if="message"
      class="nearby-stop__line"
      role="status"
      data-tid="nearby-stop-status"
    >
      {{ message }}
    </p>
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue, Watch } from 'vue-property-decorator'
import { nearbyStopOffered, sendNearbyStop } from '@/services/recovery/nearby-stop'

/**
 * The emergency stop beside "You don't have access to this printer" (KAN-12442). Shown only when the printer says a
 * nearby stop is on offer to someone with no access; hidden while that is unknown and on any failure.
 */
@Component({})
export default class NearbyStop extends Vue {
  @Prop({ type: String, required: true }) readonly apiUrl!: string

  offered = false
  busy = false
  message = ''
  private asked = 0

  @Watch('apiUrl', { immediate: true })
  async ask () {
    const mine = ++this.asked
    this.offered = false
    this.busy = false
    this.message = ''
    const offered = await nearbyStopOffered(this.apiUrl)
    if (mine === this.asked) this.offered = offered
  }

  beforeDestroy () {
    this.asked++
  }

  async stop () {
    if (this.busy) return
    this.busy = true
    const store = (this as unknown as { $store?: { state?: { config?: { uiSettings?: { general?: { confirmOnEstop?: boolean } } } } } }).$store
    if (store?.state?.config?.uiSettings?.general?.confirmOnEstop) {
      const sure = await this.$confirm(
        'Everything stops at once: the print, the heaters and the motors. The printer then has to restart before it can do anything else.',
        { title: 'Stop the printer now?', buttonTrueText: 'Stop now', buttonFalseText: 'Keep going', danger: true }
      )
      if (!sure) { this.busy = false; return }
    }
    const apiUrl = this.apiUrl
    this.message = ''
    const sent = await sendNearbyStop(apiUrl)
    if (apiUrl !== this.apiUrl) return
    this.busy = false
    this.message = sent
      ? 'Stop sent. The printer has to restart before it can do anything else.'
      : 'The printer did not take the stop. Try again, or use the printer itself.'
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

  .nearby-stop__line {
    margin: 0;
    font-size: 14px;
  }
</style>
