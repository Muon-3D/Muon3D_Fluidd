<template>
  <div
    class="conn-screen"
    :data-tid="`connection-${shown}`"
  >
    <div
      v-if="refusal"
      class="conn-screen__card"
    >
      <printer-access-request :printer-id="refusal.printerId || reportedId" />
      <nearby-stop
        :api-url="refusal.apiUrl"
        :printer-id="refusal.printerId || reportedId"
        :heard="!refusal.printerId"
      />
      <router-link
        to="/"
        class="cbtn"
      >
        Choose another printer
      </router-link>
    </div>
    <div
      v-else
      class="conn-screen__card"
    >
      <printer-still
        size="cut"
        clear
        :offline="shown === 'unreachable'"
        eager
      />
      <h1 class="conn-screen__title">
        {{ title }}
      </h1>
      <p
        v-if="address"
        class="conn-screen__address"
      >
        {{ address }}
      </p>
      <p
        v-if="reason && !offline"
        class="conn-screen__line"
        data-tid="connection-reason"
      >
        {{ reason }}
      </p>

      <div
        v-if="shown === 'connecting'"
        class="conn-screen__bar"
        role="progressbar"
        aria-label="Connecting"
      >
        <span />
      </div>

      <p
        v-if="shown === 'connecting' && retryInMs !== null && !offline"
        class="conn-screen__line"
      >
        No answer yet. Trying again in {{ retryText }}.
      </p>

      <p
        v-if="offline"
        class="conn-screen__line"
        data-tid="connection-offline"
      >
        {{ printerName }} is not the problem. It reconnects by itself when the network is back.
      </p>

      <ul
        v-if="showHelp && !offline"
        class="conn-screen__help"
        data-tid="connection-help"
      >
        <template v-if="viaCloud">
          <li>Is {{ printerName }} switched on and online? Its screen shows its Wi-Fi.</li>
          <li>Muon3D reaches it over the internet, so it needs a working Wi-Fi of its own.</li>
        </template>
        <template v-else>
          <li>Is {{ printerName }} switched on? Its screen lights up when it is.</li>
          <li>Is this device on the same Wi-Fi as {{ printerName }}?</li>
          <li v-if="hotspot">
            If it can't join a Wi-Fi, it makes its own: join <strong>{{ hotspot }}</strong>, then open this page again.
          </li>
        </template>
      </ul>

      <!-- The network has nothing to offer: the way that needs none comes first (KAN-13413). -->
      <bluetooth-way
        v-if="showHelp && wanted"
        :want="wanted"
        note="Secure, and needs no network."
      />

      <div class="conn-screen__actions">
        <button
          type="button"
          :class="['cbtn', { 'cbtn--primary': !bluetoothFirst }]"
          data-tid="connection-try-again"
          @click="tryNow"
        >
          Try again
        </button>
        <router-link
          to="/"
          class="cbtn"
        >
          Choose another printer
        </router-link>
      </div>
    </div>
  </div>
</template>

<script lang="ts">
import { Component, Mixins, Prop, Watch } from 'vue-property-decorator'
import PrinterAccessRequest from '@/components/share/PrinterAccessRequest.vue'
import NearbyStop from '@/components/share/NearbyStop.vue'
import PrinterStill from '@/components/printers/PrinterStill.vue'
import { localSession } from '@/services/muon-cloud/local-session'
import { connectedEndpointId } from '@/services/people-access/identity'
import { noteSeen } from '@/services/control/connection-proof'
import { printerTransportBinding } from '@/services/managed-session/httpTransportBinding'
import ReconnectMixin from '@/mixins/reconnect'
import { retryIn } from '@/services/connection/view'
import { tokenRefused } from '@/services/connection/token-refused'
import { bluetoothWay } from '@/services/muon-cloud/bluetooth-way'
import { deviceOffline, offlineLine } from '@/services/connection/network'
import { activeSlug, printerPagesState } from '@/services/printer-pages'
import { cloudState } from '@/services/muon-cloud/state'
import { bluetoothWhy } from '@/services/muon-ble/unavailable'
import { setLoadingPage, waitedFor } from '@/services/control/loading-page'
import { printerNames } from '@/services/control/printer-names'
import type { WantedPrinter } from '@/services/muon-cloud/bluetooth-way'
import BluetoothWay from '@/components/muon-cloud/BluetoothWay.vue'

/** After this long connecting, the screen says what to check. */
const HELP_AFTER_MS = 8000

/**
 * Instead of a printer's page until Fluidd has reached it once: the
 * printer, the address it is trying and, if it can't, what to check.
 * After the first connection a drop keeps the page instead
 * (ConnectionBanner).
 */
@Component({ components: { BluetoothWay, PrinterAccessRequest, NearbyStop, PrinterStill } })
export default class ConnectingScreen extends Mixins(ReconnectMixin) {
  @Prop({ type: String, required: true })
  readonly state!: 'connecting' | 'unreachable'

  shownAt = Date.now()
  reportedId: string | null = null

  /** KAN-15084: the words have been said. */
  said = false

  /** The printer, by each name this screen has for it: the loading page's clock is for that printer. */
  get clockNames (): string[] {
    // The page's own slug first: it is the one the opening page had, whatever this printer has learned to be called since.
    const routed = this.$route?.params?.printer
    return printerNames(routed ?? activeSlug(), this.activeInstance?.apiUrl, cloudState.activePrinterId, this.activeInstance?.endpointId, activeSlug())
  }

  /**
   * A loading page to the top bar (KAN-15082): connecting, with no refusal, and not saying that this device is offline.
   * Told before the words are looked at, so that another printer's screen never reads the last one's clock.
   */
  get loading (): boolean {
    return this.shown === 'connecting' && !this.refusal && !this.offline
  }

  get told (): string {
    return JSON.stringify([this.loading, this.clockNames])
  }

  @Watch('told', { immediate: true })
  onTold () {
    setLoadingPage(this, this.loading, this.clockNames)
  }

  /** Another printer: what was said was about the last one. */
  get waitingFor (): string | undefined {
    return this.activeInstance?.endpointId ?? this.activeInstance?.apiUrl
  }

  @Watch('waitingFor')
  onWaitingFor () {
    this.said = false
    setLoadingPage(this, this.loading, this.clockNames)
    this.said = this.wordsDue
  }

  /** The one-shot token was refused: the printer wants a sign-in (KAN-15084). */
  get signInAsked (): boolean {
    return tokenRefused.now && this.$store.state.socket.connecting
  }

  /** Time for the words, but never over a choice the person has under way. Once said, they stay. */
  get wordsDue (): boolean {
    return (waitedFor(this.clockNames) || this.signInAsked) && bluetoothWay.phase === null
  }

  @Watch('wordsDue', { immediate: true })
  onWordsDue (due: boolean) {
    if (due) this.said = true
  }

  /** What the screen presents: "Can't reach" once it is time to say something, while the trying goes on. */
  get shown (): 'connecting' | 'unreachable' {
    return this.said ? 'unreachable' : this.state
  }

  get title (): string {
    if (this.offline) return this.offlineText
    if (this.shown !== 'unreachable') return `Connecting to ${this.printerName}`
    return this.signInAsked ? `${this.printerName} asks for a sign-in` : `Can't reach ${this.printerName}`
  }

  get refusal () {
    return localSession.refused?.apiUrl === this.activeInstance?.apiUrl ? localSession.refused : null
  }

  @Watch('refusal', { immediate: true })
  async identify () {
    this.reportedId = null
    const refusal = this.refusal
    if (!refusal || refusal.printerId) return
    const id = await connectedEndpointId()
    if (this.refusal !== refusal) return
    this.reportedId = id
    // It named itself there, where the page's own client asked that address.
    if (id && this.$httpClient?.defaults.baseURL === refusal.apiUrl && !printerTransportBinding.remote) noteSeen(id, refusal.apiUrl)
    // The bar's stop is for the same printer: it is told who that is (KAN-13215).
    this.$set(refusal, 'reportedId', id)
  }

  /** The printer this screen can't reach, for the browser's Bluetooth list. */
  get wanted (): WantedPrinter | null {
    const id = cloudState.activePrinterId ?? this.activeInstance?.endpointId
    return id ? { id, name: this.printerName } : null
  }

  get bluetoothFirst (): boolean {
    return this.showHelp && !!this.wanted && !bluetoothWhy()
  }

  get showHelp (): boolean {
    return this.shown === 'unreachable' || this.now - this.shownAt >= HELP_AFTER_MS
  }

  beforeDestroy () {
    setLoadingPage(this, false)
  }

  /** Why the secure name did not open it, or that the browser's question is open (KAN-9478). */
  get reason (): string | null {
    return printerPagesState.reason
  }

  get offline (): boolean {
    return deviceOffline()
  }

  get offlineText (): string {
    return offlineLine()
  }

  get retryText (): string {
    return retryIn(this.retryInMs ?? 0)
  }

  /** The hotspot an M1 makes when it can't join a Wi-Fi: Muon- and its address name (Muon-boxwood-367a). */
  get hotspot (): string | null {
    const slug = activeSlug()
    return slug && /-[0-9a-f]{4}$/.test(slug) ? `Muon-${slug}` : null
  }
}
</script>

<style lang="scss" scoped>
  .conn-screen {
    display: flex;
    justify-content: center;
    padding: 48px 16px;
  }

  .conn-screen__card {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    width: 100%;
    max-width: 460px;
    padding: 32px 24px;
    border-radius: 24px;
    background: var(--m3d-surface);
    color: var(--m3d-text);
    text-align: center;
  }

  .conn-screen__title {
    margin: 8px 0 0;
    font-size: 22px;
    font-weight: 700;
  }

  .conn-screen__address {
    margin: 0;
    color: var(--m3d-text-muted);
    font-family: var(--m3d-font-mono, monospace);
    font-size: 13px;
  }

  .conn-screen__bar {
    position: relative;
    width: 100%;
    max-width: 260px;
    height: 6px;
    overflow: hidden;
    border-radius: 999px;
    background: var(--m3d-surface-2);

    span {
      position: absolute;
      inset: 0 auto 0 0;
      width: 35%;
      border-radius: inherit;
      background: var(--m3d-accent);
      animation: conn-slide 1.4s ease-in-out infinite;
    }
  }

  @keyframes conn-slide {
    from { transform: translateX(-100%); }
    to { transform: translateX(300%); }
  }

  .conn-screen__line {
    margin: 0;
    color: var(--m3d-text-muted);
    font-size: 14px;
  }

  .conn-screen__help {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin: 8px 0 0;
    padding: 14px 16px 14px 32px;
    border-radius: 16px;
    background: var(--m3d-surface-2);
    font-size: 14px;
    text-align: left;
  }

  .conn-screen__actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 8px;
    margin-top: 8px;
  }
</style>
