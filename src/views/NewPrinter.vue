<template>
  <div
    class="new-printer"
    data-tid="new-printer"
  >
    <header class="new-printer__top">
      <span class="muon-wordmark">MUON3D</span>
    </header>

    <main class="new-printer__body">
      <template v-if="!showWalk">
        <h1 class="new-printer__title">
          {{ $t('app.muon.new_printer.title') }}
        </h1>
        <p
          v-if="printerLabel"
          class="new-printer__name"
          data-tid="new-printer-name"
        >
          {{ printerLabel }}
        </p>

        <p
          v-if="mismatch"
          class="new-printer__note is-boxed"
          role="alert"
          data-tid="new-printer-mismatch"
        >
          {{ mismatchText }}
        </p>
        <p
          v-else-if="heldBy"
          class="new-printer__note is-boxed"
          role="status"
          data-tid="new-printer-held"
        >
          {{ $t('app.muon.new_printer.held', { device: heldBy }) }}
        </p>

        <!-- The app, only once it is in the stores (APP_STORES), and never from the printer's own Wi-Fi: no internet there. -->
        <template v-if="offerDownload">
          <a
            v-if="storeUrl"
            class="lib-btn lib-btn--pri new-printer__main"
            :href="storeUrl"
            data-tid="new-printer-get-app"
          >{{ $t('app.muon.new_printer.get_app') }}</a>
          <figure
            v-else
            class="new-printer__qr"
            data-tid="new-printer-qr"
          >
            <app-qr-code
              :value="phoneLink"
              :size="160"
            />
            <figcaption>{{ $t('app.muon.new_printer.scan') }}</figcaption>
          </figure>
        </template>

        <button
          v-if="!mismatch && !joinFirst"
          type="button"
          class="lib-btn new-printer__main"
          :class="{ 'lib-btn--pri': !offerDownload }"
          data-tid="new-printer-start"
          :disabled="checking"
          @click="start"
        >
          {{ $t(heldBy ? 'app.muon.new_printer.follow' : 'app.muon.new_printer.start') }}
        </button>

        <p
          v-if="joinFirst"
          class="new-printer__note is-boxed"
          role="alert"
          data-tid="new-printer-unreachable"
        >
          {{ $t(isPhoneWithoutBluetooth ? 'app.muon.new_printer.join_wifi' : 'app.muon.new_printer.unreachable') }}
        </p>
        <p
          v-if="btNote"
          class="new-printer__note is-boxed"
          role="alert"
        >
          {{ btNote }}
        </p>
        <button
          v-if="joinFirst"
          type="button"
          class="lib-btn new-printer__main"
          data-tid="new-printer-retry"
          @click="look"
        >
          {{ $t('app.muon.new_printer.try_again') }}
        </button>

        <p
          class="new-printer__note"
          data-tid="new-printer-app"
        >
          {{ appLine }}
        </p>
      </template>

      <!-- The same walk /setup runs, on the same service. -->
      <div
        v-else
        class="new-printer__walk"
        data-tid="new-printer-walk"
      >
        <setup-wifi-steps
          :client="client"
          :auto-start="identityMatches"
          :encrypted-ways="encryptedWays"
          :check-printer="checkPrinter"
          @encrypted-way="startBluetooth(heardNow())"
        >
          <template #done>
            <a
              class="lib-btn lib-btn--pri new-printer__main"
              :href="printerUrl"
              data-tid="new-printer-open"
            >{{ $t('app.muon.setup.open', { name: printerName }) }}</a>
          </template>
        </setup-wifi-steps>
      </div>

      <!-- The way back: a fresh load from the printer's own page, a plain route change on hosted Control. -->
      <a
        v-if="printerServed"
        class="new-printer__back"
        data-tid="new-printer-not-now"
        :href="printerUrl"
      >{{ $t('app.muon.new_printer.not_now') }}</a>
      <router-link
        v-else
        to="/"
        class="new-printer__back"
        data-tid="new-printer-not-now"
      >
        {{ $t('app.muon.new_printer.not_now') }}
      </router-link>
    </main>

    <!-- Hosted Control, reaching the printer over Bluetooth. -->
    <bluetooth-setup-dialog
      v-if="btPrinter"
      v-model="btOpen"
      :printer="btPrinter"
      :expect="endpointPrefix"
      auto-start
      @finished="onBluetoothFinished"
    />
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import SetupWifiSteps from '@/components/muon-setup/SetupWifiSteps.vue'
import BluetoothSetupDialog from '@/components/muon-ble/BluetoothSetupDialog.vue'
import AppQrCode from '@/components/ui/AppQrCode.vue'
import { HOTSPOT_ADDRESS, type SetupClient } from '@/services/muon-setup/client'
import { bluetoothPrinterFor, ENDPOINT_PREFIX, hostedPage, isAsked, readPrinterIdentity, resolveSetupRoute, setupClientFor, suffixOf, type SetupRoute } from '@/services/muon-setup/route'
import { lanFetch } from '@/services/muon-cloud/discovery'
import { USE_BLUETOOTH, type EncryptedWay } from '@/services/wifi/plain-send'
import { setupState } from '@/services/muon-setup/state'
import { holderName, thisDevice } from '@/services/muon-setup/device'
import { hasAppSetup } from '@/services/muon-setup/types'
import { APP_STORES } from '@/services/suite/app-links'
import { bluetoothSupport } from '@/services/muon-ble/webBluetooth'
import { lookNearby, type NearbyPrinter } from '@/services/muon-ble/nearby'

/** The address the printer's QR code carries. */
const NEW_PAGE_URL = 'https://control.muon3d.com/new'

/**
 * The page behind the printer's QR code (KAN-13103): get the app, or "Set up
 * here". One page for both its addresses, `/new?p={16 hex of the EndpointId}`
 * and `/printers/new/{4-hex suffix}` (KAN-9303), on hosted Control and on the
 * printer's own Wi-Fi alike. It needs no file from outside the build.
 *
 * Contract with MuonOS (KAN-9476): the printer's hotspot redirects to
 * `/printers/new/<identity suffix, lowercased>?from=hotspot`, where the suffix
 * is the 4-hex `suffix` from /server/muon/identity. `id` is matched
 * case-insensitively and `from=hotspot` is kept exactly as it is.
 *
 * The app's download is offered only when `APP_STORES` has both addresses,
 * and not from the printer's own Wi-Fi.
 */
@Component({
  components: { SetupWifiSteps, BluetoothSetupDialog, AppQrCode },
  metaInfo () {
    return { title: this.$t('app.muon.new_printer.title').toString() }
  }
})
export default class NewPrinter extends Vue {
  @Prop({ type: String, default: '' })
  readonly id!: string

  @Prop({ type: [String, Array], default: '' })
  readonly p!: string | string[]

  @Prop({ type: [String, Array], default: '' })
  readonly from!: string | string[]

  /** The store addresses; a test gives its own. */
  @Prop({ type: Object, default: () => APP_STORES })
  readonly stores!: { ios: string, android: string }

  started = false

  /** How set-up reaches this printer (KAN-9493): null until the look at it settles. */
  route: SetupRoute | null = null

  /** The look at the printer is still going: the button waits for it. */
  checking = true

  /** "Set up here" was pressed and nothing reaches the printer. */
  pressedUnreached = false

  /** Hosted Control over Bluetooth: the printer the sheet is for, and whether it is open. */
  btPrinter: NearbyPrinter | null = null
  btOpen = false
  btNote = ''

  private lookup: AbortController | null = null

  private first (value: string | string[]): string {
    return (Array.isArray(value) ? value[0] : value) ?? ''
  }

  /** The `p` of the QR code, lower case; '' when the link carries none or something else. */
  get endpointPrefix (): string {
    const p = this.first(this.p).trim().toLowerCase()
    return ENDPOINT_PREFIX.test(p) ? p : ''
  }

  /** Which printer the link names: its suffix, the start of its EndpointId, or '' for none. */
  get asked (): string {
    return this.id.trim() || this.endpointPrefix
  }

  /** The printer says its set-up is complete: nothing to start, only the way on. */
  get complete (): boolean {
    return setupState.state?.state === 'complete'
  }

  /** The walkthrough shows: set-up started here, or the printer is already set up. */
  get showWalk (): boolean {
    return this.started || (this.complete && this.identityMatches)
  }

  /**
   * The printer answered, and it is the one this link is for (or the link names none and the printer served the
   * page). Only then does set-up start by itself or show a finished printer.
   */
  get identityMatches (): boolean {
    if (!this.route || this.mismatch) return false
    if (!this.asked) return this.route.kind === 'origin'
    return this.knownSuffix !== '' || this.route.kind === 'origin'
  }

  get printerName (): string {
    return setupState.state?.printer?.name ?? this.serial
  }

  /** "Walnut · 8987" once the printer said so; the link's own four digits before. */
  get printerLabel (): string {
    const heard = this.route?.kind === 'bluetooth' ? this.route.printer?.display : ''
    return setupState.state?.printer?.display ?? heard ?? (this.serial ? this.$t('app.muon.new_printer.serial', { id: this.serial }).toString() : '')
  }

  /** The printer's own page: a plain link that loads Control fresh, as /setup's "Open" does. */
  get printerUrl (): string {
    return new URL(import.meta.env.BASE_URL || '/', window.location.href).href
  }

  get viaHotspot (): boolean {
    return this.first(this.from) === 'hotspot' || window.location.hostname === HOTSPOT_ADDRESS
  }

  get printerServed (): boolean {
    return this.viaHotspot || !hostedPage()
  }

  get serial (): string {
    return this.id.trim().toUpperCase()
  }

  /** The printer's own identity suffix; empty while unknown. */
  get knownSuffix (): string {
    return this.route && 'suffix' in this.route ? this.route.suffix : ''
  }

  /** The link is for another printer than the one that answered. */
  get mismatch (): boolean {
    if (!this.asked || !this.route || !('suffix' in this.route)) return false
    const endpointId = this.route.kind === 'origin' ? this.route.endpointId ?? '' : ''
    // Unknown is not another: an older printer may not say.
    if (ENDPOINT_PREFIX.test(this.asked)) return endpointId !== '' && !endpointId.startsWith(this.asked)
    return this.knownSuffix !== '' && !isAsked(this.asked, { suffix: this.knownSuffix, endpointId })
  }

  get mismatchText (): string {
    return this.serial
      ? this.$t('app.muon.new_printer.mismatch', { link: this.serial, printer: this.knownSuffix.toUpperCase() }).toString()
      : this.$t('app.muon.new_printer.mismatch_link').toString()
  }

  /** Another device is setting it up right now (`app_setup`): who. */
  get heldBy (): string {
    const state = setupState.state
    const driver = state?.driver
    if (!hasAppSetup(state) || !driver || driver.lapsed || driver.kind === 'panel' || driver.client_id === setupState.local.clientId) return ''
    return holderName(driver)
  }

  get device () {
    return thisDevice()
  }

  private get platform (): 'ios' | 'android' | 'computer' {
    if (this.device === 'iphone' || this.device === 'ipad') return 'ios'
    return this.device === 'android' ? 'android' : 'computer'
  }

  get inStores (): boolean {
    return !!this.stores.ios && !!this.stores.android
  }

  get offerDownload (): boolean {
    return this.inStores && !this.viaHotspot
  }

  /** The store for this phone; '' on a computer, which gets a code to scan instead. */
  get storeUrl (): string {
    return this.platform === 'computer' ? '' : this.stores[this.platform]
  }

  get phoneLink (): string {
    return this.endpointPrefix ? `${NEW_PAGE_URL}?p=${this.endpointPrefix}` : NEW_PAGE_URL
  }

  get appLine (): string {
    if (!this.inStores) return this.$t('app.muon.new_printer.app.coming').toString()
    return this.$t(`app.muon.new_printer.app.${this.viaHotspot ? 'offline' : 'open'}`).toString()
  }

  /** "Set up here" found no way to the printer: join its Wi-Fi first. */
  get joinFirst (): boolean {
    return this.pressedUnreached && this.route?.kind === 'none'
  }

  get isPhoneWithoutBluetooth (): boolean {
    return this.platform !== 'computer' && !bluetoothSupport().supported
  }

  get client (): SetupClient {
    return setupClientFor(this.route)
  }

  heardNow (): NearbyPrinter | null {
    return bluetoothPrinterFor(this.asked)
  }

  /** Bluetooth, when this printer is heard right now (KAN-12698). A secure name would already be the route. */
  get encryptedWays (): EncryptedWay[] {
    // Only a LAN route at a plain address ever asks.
    if (this.route?.kind !== 'lan' || !this.client.sendsPlain?.()) return []
    return this.heardNow() ? [{ id: 'bluetooth', label: USE_BLUETOOTH }] : []
  }

  /** Who answers where the password would go. The page's own origin is the printer that served it. */
  checkPrinter = async (): Promise<'match' | 'mismatch' | 'unknown'> => {
    if (this.route?.kind === 'origin') {
      // Asked again of the page's own printer: the address can have become another's since the page loaded.
      const own = await readPrinterIdentity('')
      const known = ENDPOINT_PREFIX.test(this.asked) ? own.endpointId : own.suffix
      return this.asked && known && !isAsked(this.asked, own) ? 'mismatch' : 'match'
    }
    if (this.route?.kind !== 'lan') return 'unknown'
    const there = await readPrinterIdentity(this.route.origin, { fetchImpl: (url, init) => lanFetch(url, { ...init, redirect: 'error' }) })
    if (!there.suffix) return 'unknown'
    return isAsked(this.asked, there) ? 'match' : 'mismatch'
  }

  created () {
    return this.look()
  }

  /** One look at the printer: to check the link is for it, and to find how to reach it. */
  async look () {
    this.lookup?.abort()
    const lookup = this.lookup = new AbortController()
    this.checking = true
    this.pressedUnreached = false
    this.route = null
    try {
      const route = await resolveSetupRoute(this.asked, lookup.signal)
      if (!lookup.signal.aborted) {
        this.route = route
        // So a printer that is already set up, or one another device holds, says so before any press.
        if (route.kind === 'origin' || route.kind === 'lan') Promise.resolve(this.client.get()).catch(() => null)
      }
    } catch {
      if (!lookup.signal.aborted) this.route = { kind: 'origin', suffix: '' }
    } finally {
      if (!lookup.signal.aborted) this.checking = false
    }
  }

  async start () {
    if (this.checking || this.mismatch || !this.route) return
    if (this.route.kind === 'none') {
      this.pressedUnreached = true
      return
    }
    if (this.route.kind === 'bluetooth') return this.startBluetooth(this.route.printer)
    this.started = true
    this.client.start()
  }

  /** From the click (the browser's chooser needs one): the printer heard already, or the one the person picks. */
  async startBluetooth (heard: NearbyPrinter | null) {
    this.btNote = ''
    const printer = heard ?? await lookNearby()
    if (!printer) return
    // By its name here; by its EndpointId the dialog checks once connected.
    const named = suffixOf(printer.localName) || suffixOf(printer.display)
    if (this.serial && named.toUpperCase() !== this.serial) {
      this.btNote = this.$t('app.muon.new_printer.mismatch', { link: this.serial, printer: named.toUpperCase() || '?' }).toString()
      return
    }
    this.btPrinter = printer
    this.btOpen = true
  }

  onBluetoothFinished () {
    this.btOpen = false
    this.$router.push('/').catch(() => undefined)
  }

  beforeDestroy () {
    this.lookup?.abort()
  }

  destroyed () {
    if (this.started) this.client.stop()
  }
}
</script>

<style lang="scss" scoped>
.new-printer {
  min-height: 100vh;
  color: var(--m3d-text);
}

.new-printer__top {
  display: flex;
  justify-content: center;
  padding: 20px 16px 8px;
}

.new-printer__body {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 12px;
  max-width: 440px;
  margin: 0 auto;
  padding: 32px 20px;
  text-align: center;
}

.new-printer__title {
  margin: 0;
  font-size: 28px;
  line-height: 36px;
}

.new-printer__name {
  margin: -4px 0 16px;
  color: var(--m3d-text-muted);
}

.new-printer__main {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  min-height: 52px;
  font-size: 16px;
  text-decoration: none;
}

.new-printer__note {
  margin: 4px 0 0;
  color: var(--m3d-text-muted);
  font-size: var(--m3d-text-sm);
  line-height: 20px;

  &.is-boxed {
    margin: 0;
    padding: 12px 16px;
    border: 1px solid var(--m3d-border);
    border-radius: 12px;
    color: var(--m3d-text);
  }
}

.new-printer__qr {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  margin: 0;
  color: var(--m3d-text-muted);
  font-size: var(--m3d-text-sm);
}

.new-printer__walk {
  text-align: left;
}

.new-printer__back {
  display: inline-flex;
  align-self: center;
  align-items: center;
  min-height: 44px;
  margin-top: 16px;
  font-size: var(--m3d-text-sm);
}

@media (min-width: 700px) {
  .new-printer__body {
    padding-top: 72px;
  }
}
</style>
