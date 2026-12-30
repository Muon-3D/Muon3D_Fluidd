<template>
  <div
    class="conn-bar"
    :class="`conn-bar--${kind}`"
    role="status"
    aria-live="polite"
    :data-tid="`connection-${kind}`"
  >
    <span
      v-if="kind === 'quiet'"
      class="conn-bar__dot"
    />
    <frame-icon
      v-else
      name="wifi"
      class="conn-bar__icon"
    />
    <div class="conn-bar__text">
      <strong v-if="reporting">{{ checking }}</strong>
      <strong v-else>{{ title }}</strong>
      <span>{{ detail }}</span>
    </div>
    <button
      v-if="kind !== 'quiet' && !trying"
      type="button"
      class="cbtn conn-bar__btn"
      data-tid="connection-try-now"
      @click="tryNow"
    >
      Try now
    </button>
  </div>
</template>

<script lang="ts">
import { Component, Mixins, Prop } from 'vue-property-decorator'
import { listingText } from '@/services/muon-cloud/listing'
import { reportingAgain } from '@/services/muon-cloud/address-check'
import ReconnectMixin from '@/mixins/reconnect'
import { retryIn } from '@/services/connection/view'
import { deviceOffline, offlineLine } from '@/services/connection/network'
import { bluetoothOpening } from '@/services/muon-ble/link'
import { cloudState } from '@/services/muon-cloud/state'
import { activationState } from '@/services/muon-cloud/activate'
import { knownPrinter } from '@/services/control/stop-ways'

/**
 * Over a page whose printer has gone quiet or dropped (the concept sheet's
 * States board): it says so and keeps trying, and the page underneath
 * keeps its last view instead of being torn down.
 */
@Component({})
export default class ConnectionBanner extends Mixins(ReconnectMixin) {
  @Prop({ type: String, required: true })
  readonly kind!: 'reconnecting' | 'quiet' | 'offline'

  /** A try is running now, rather than waiting its turn. */
  get trying (): boolean {
    return this.socketConnecting && !this.retryPending
  }

  /** Re-opening onto Bluetooth after Connect over Bluetooth: a wait the person asked for, not a drop. */
  get switchingToBluetooth (): boolean {
    const id = cloudState.activePrinterId
    return this.kind === 'reconnecting' && !!id && bluetoothOpening(id)
  }

  /** No network on this device: the printer is not the one to blame (KAN-9446). */
  get deviceOffline (): boolean {
    return this.kind !== 'quiet' && deviceOffline()
  }

  /**
   * Why nothing is tried: another printer answered at this one's address. The way on is that one's own page, or, where
   * nobody here knows it, perhaps this one's: a printer installed afresh has a new identity, and its page opens anew.
   */
  get addressTaken (): string {
    const { mismatch, error } = activationState
    if (this.trying || this.retryInMs !== null || !mismatch || !error) return ''
    return knownPrinter(mismatch.foundId)
      ? `${error} ${mismatch.foundName || 'That one'} is under All printers.`
      : `${error} If ${this.printerName} was installed afresh, reload this page.`
  }

  /** A check of the address names itself in the title of a drop. What the page says of its view, and Try now, stay. */
  get reporting (): boolean {
    return this.kind !== 'quiet' && !this.switchingToBluetooth && !this.deviceOffline && !activationState.mismatch &&
      reportingAgain(cloudState.activePrinterId)
  }

  get checking (): string {
    return listingText('checking')
  }

  get title (): string {
    if (this.deviceOffline) return offlineLine()
    if (this.kind === 'quiet') return `No word from ${this.printerName} for a few seconds`
    if (this.switchingToBluetooth) return 'Switching to Bluetooth…'
    return this.kind === 'offline' ? 'Offline' : 'Reconnecting…'
  }

  get detail (): string {
    if (this.deviceOffline) return `${this.printerName} reconnects by itself when the network is back. The page keeps its last view.`
    if (this.kind === 'quiet') return 'Probably a slow network. Nothing is lost.'
    if (this.switchingToBluetooth) return `Bringing up the Bluetooth link to ${this.printerName}. The page keeps its last view.`
    if (this.kind === 'offline') return `${this.printerName} has been offline for at least two minutes. The page keeps its last view.`
    if (this.addressTaken) return this.addressTaken
    const wait = this.retryInMs
    const when = this.trying ? 'Trying again now.' : wait !== null ? `Trying again in ${retryIn(wait)}.` : 'Not trying.'
    return `${when} The page keeps its last view.`
  }
}
</script>

<style lang="scss" scoped>
  .conn-bar {
    display: flex;
    align-items: center;
    gap: 12px;
    margin: 0 0 16px;
    padding: 10px 12px 10px 16px;
    border-radius: 16px;
    color: var(--m3d-text);
  }

  .conn-bar--reconnecting {
    background: color-mix(in srgb, var(--m3d-warning) 16%, var(--m3d-surface));
  }

  .conn-bar--offline {
    background: var(--m3d-surface);
  }

  .conn-bar--quiet {
    background: var(--m3d-surface);
  }

  .conn-bar__icon {
    flex: none;
    color: var(--m3d-warning);
  }

  .conn-bar__dot {
    flex: none;
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: var(--m3d-warning);
  }

  .conn-bar__text {
    display: flex;
    flex: 1 1 auto;
    flex-wrap: wrap;
    gap: 2px 10px;
    min-width: 0;
    font-size: 14px;

    span {
      color: var(--m3d-text-muted);
    }
  }

  .conn-bar__btn {
    height: 34px;
  }
</style>
