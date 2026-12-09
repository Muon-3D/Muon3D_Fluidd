<template>
  <div
    class="printer-opening"
    data-tid="printer-opening"
  >
    <template v-if="missing">
      <v-icon
        x-large
        class="mb-4 printer-opening__icon"
      >
        $printer3d
      </v-icon>
      <h2 class="printer-opening__title">
        No printer called {{ slug }} here
      </h2>
      <p class="printer-opening__text">
        This browser doesn't know that printer. It may be on another network,
        saved in another browser, or linked to another account.
      </p>
      <v-btn
        color="primary"
        to="/"
        data-tid="printer-opening-all"
      >
        All printers
      </v-btn>
    </template>

    <template v-else-if="error">
      <v-icon
        x-large
        class="mb-4 printer-opening__icon"
      >
        $alertCircle
      </v-icon>
      <h2 class="printer-opening__title">
        {{ offline ? offlineText : presence === 'offline' ? 'Offline' : `Couldn't open ${name}` }}
      </h2>
      <p
        v-if="offline"
        class="printer-opening__text"
        data-tid="printer-opening-offline"
      >
        It reconnects by itself when the network is back.
      </p>
      <p
        v-else
        class="printer-opening__text"
      >
        {{ error }}
      </p>
      <div class="printer-opening__actions">
        <v-btn
          v-if="fallbackUrl"
          color="primary"
          :href="fallbackUrl"
        >
          Open its own page
        </v-btn>
        <v-btn
          v-if="pairingOffer"
          color="primary"
          data-tid="pair-offer"
          @click="pair"
        >
          Pair this browser
        </v-btn>
        <v-btn
          text
          @click="retry"
        >
          Try again
        </v-btn>
        <v-btn
          text
          to="/"
        >
          All printers
        </v-btn>
      </div>
    </template>

    <template v-else>
      <v-progress-circular
        indeterminate
        size="40"
        width="3"
        color="primary"
        class="mb-4"
      />
      <h2 class="printer-opening__title">
        {{ presence === 'reconnecting' ? 'Reconnecting…' : `Opening ${name}…` }}
      </h2>
    </template>
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue, Watch } from 'vue-property-decorator'
import { deviceOffline, offlineLine, onNetworkBack } from '@/services/connection/network'
import { activationState } from '@/services/muon-cloud/activate'
import { cloudState, reachablePrinters } from '@/services/muon-cloud/state'
import { consolePresence, type CloudPresence } from '@/services/muon-cloud/presence'
import { startPairing } from '@/services/muon-ble/pairing'
import { openPrinterAt, printerPagesState, resolveSlug } from '@/services/printer-pages'

/**
 * Shown on a printer's page while Fluidd is on another printer: opening the
 * one the address names, or why it can't. Never the last printer's page under
 * this printer's address.
 */
@Component({})
export default class PrinterOpening extends Vue {
  @Prop({ type: String, required: true })
  readonly slug!: string

  get presence (): CloudPresence {
    const target = resolveSlug(this.slug)
    const printer = target?.kind === 'cloud' ? cloudState.printers.find(p => p.id === target.printerId) : undefined
    const status = printer ? cloudState.status[printer.id] : undefined
    return printer ? consolePresence(printer, status?.updatedAt ?? Date.now()) : 'online'
  }

  get name (): string {
    const target = resolveSlug(this.slug)
    if (target?.kind === 'local') return target.instance.name || this.slug
    if (target?.kind === 'cloud') return reachablePrinters().find(p => p.id === target.printerId)?.name ?? this.slug
    return this.slug
  }

  /** Only once the account's printers are known: one of them may be it. */
  get missing (): boolean {
    return printerPagesState.missing === this.slug && (cloudState.ready || !cloudState.account)
  }

  get error (): string | null {
    return activationState.switching ? null : activationState.error
  }

  /** No network on this device: say that, never that the printer could not be opened. */
  get offline (): boolean {
    return deviceOffline()
  }

  get offlineText (): string {
    return offlineLine()
  }

  stopNetworkWatch: (() => void) | null = null

  /** The network is back: open it again with no click (KAN-9446). */
  mounted () {
    this.stopNetworkWatch = onNetworkBack(() => {
      if (this.error && !this.pairingOffer && !this.missing) this.retry()
    })
  }

  beforeDestroy () {
    this.stopNetworkWatch?.()
  }

  get fallbackUrl (): string | null {
    return activationState.fallbackUrl
  }

  /** The printer that refused this browser over Bluetooth, when it is the one this page opens. */
  get pairingOffer (): string | null {
    const target = resolveSlug(this.slug)
    const id = activationState.pairing
    return id && target?.kind === 'cloud' && target.printerId === id ? id : null
  }

  pair () {
    if (this.pairingOffer) startPairing(this.pairingOffer).catch(() => {})
  }

  /**
   * The printer was switched on while this page said it could not open it
   * (Jack, 17 Nov, KAN-3783): the account's printer list says online now, so
   * open it again, with no refresh and no click. Only on the change to online,
   * so a printer that is online and still fails to open is not retried in a loop.
   */
  @Watch('presence')
  onPresence (now: CloudPresence, was: CloudPresence) {
    if (now !== 'online' || was === 'online') return
    if (!this.error || this.pairingOffer || resolveSlug(this.slug)?.kind !== 'cloud') return
    this.retry()
  }

  retry () {
    activationState.error = null
    openPrinterAt(this.slug).catch(() => {})
  }
}
</script>

<style lang="scss" scoped>
.printer-opening {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  min-height: 60vh;
  padding: 24px;
}

.printer-opening__icon {
  opacity: .6;
}

.printer-opening__title {
  font-size: 22px;
  font-weight: 600;
  margin-bottom: 8px;
}

.printer-opening__text {
  max-width: 440px;
  opacity: .75;
  margin-bottom: 20px;
}

.printer-opening__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  justify-content: center;
}
</style>
