<template>
  <!-- The printer served this page (its own Wi-Fi, or its address): the walk it has always had. -->
  <setup
    v-if="printerServed"
    auto-start
  />
  <div
    v-else
    class="setup-find"
    data-tid="setup-find"
  >
    <header class="setup-find__top">
      <span class="muon-wordmark">MUON3D</span>
    </header>

    <main class="setup-find__body">
      <div
        v-if="started"
        class="setup-find__walk"
        data-tid="setup-find-walk"
      >
        <setup-wifi-steps
          :client="client"
          auto-start
          :encrypted-ways="encryptedWays"
          :check-printer="checkPrinter"
          @encrypted-way="startBluetooth(heardNow())"
        >
          <template #done>
            <a
              class="lib-btn lib-btn--pri setup-find__main"
              href="/"
            >{{ $t('app.muon.new_printer.all_printers') }}</a>
          </template>
        </setup-wifi-steps>
      </div>

      <template v-else>
        <h1 class="setup-find__title">
          {{ $t('app.muon.new_printer.find.title') }}
        </h1>

        <p
          v-if="looking"
          class="setup-find__doing"
          role="status"
          data-tid="setup-find-looking"
        >
          <v-progress-circular
            indeterminate
            size="16"
            width="2"
          />
          {{ $t('app.muon.new_printer.find.looking') }}
        </p>

        <!-- Several new ones on this network: the person says which. -->
        <template v-else-if="several.length">
          <p class="setup-find__note">
            {{ $t('app.muon.new_printer.find.several') }}
          </p>
          <button
            v-for="printer in several"
            :key="printer.endpointId"
            type="button"
            class="lib-btn setup-find__main"
            data-tid="setup-find-choice"
            @click="choose(printer)"
          >
            {{ printer.name }}
          </button>
        </template>

        <template v-else>
          <p
            class="setup-find__note is-boxed"
            data-tid="setup-find-nothing"
          >
            {{ $t(`app.muon.new_printer.find.${bluetoothHere ? 'nothing' : 'no_bluetooth'}`) }}
          </p>
          <button
            v-if="bluetoothHere"
            type="button"
            class="lib-btn lib-btn--pri setup-find__main"
            data-tid="setup-find-bluetooth"
            @click="startBluetooth(null)"
          >
            {{ $t('app.muon.new_printer.find.bluetooth') }}
          </button>
          <ul
            class="setup-find__checks"
            data-tid="setup-find-checks"
          >
            <li>{{ $t('app.muon.new_printer.find.check_power') }}</li>
            <li>{{ $t('app.muon.new_printer.find.check_wifi') }}</li>
            <li v-if="bluetoothHere">
              {{ $t('app.muon.new_printer.find.check_near') }}
            </li>
          </ul>
          <p
            v-if="btNote"
            class="setup-find__note is-boxed"
            role="alert"
          >
            {{ btNote }}
          </p>
          <button
            type="button"
            class="lib-btn setup-find__main"
            data-tid="setup-find-again"
            @click="look"
          >
            {{ $t('app.muon.new_printer.try_again') }}
          </button>
        </template>
      </template>

      <a
        class="setup-find__back"
        href="/"
      >{{ $t('app.muon.new_printer.not_now') }}</a>
    </main>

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
import Setup from './Setup.vue'
import SetupWifiSteps from '@/components/muon-setup/SetupWifiSteps.vue'
import BluetoothSetupDialog from '@/components/muon-ble/BluetoothSetupDialog.vue'
import { HOTSPOT_ADDRESS, type SetupClient } from '@/services/muon-setup/client'
import { bluetoothPrinterFor, ENDPOINT_PREFIX, hostedPage, isAsked, readPrinterIdentity, resolveSetupRoute, setupClientFor, suffixOf, type SetupRoute } from '@/services/muon-setup/route'
import { discoverPrinters, discoveryState, lanFetch, refreshCloudNearby, type LanPrinter } from '@/services/muon-cloud/discovery'
import { USE_BLUETOOTH, type EncryptedWay } from '@/services/wifi/plain-send'
import { bluetoothSupport } from '@/services/muon-ble/webBluetooth'
import { lookNearby, type NearbyPrinter } from '@/services/muon-ble/nearby'

/** A printer that says it is waiting to be set up. */
const isUnset = (printer: LanPrinter): boolean => printer.setup === 'new' || printer.setup === 'in_progress'

/**
 * "Set up here" (KAN-13103): this page does one thing, find the printer and set it up.
 *
 * A browser can only find printers on the same network, the one whose Wi-Fi it joined (then the printer serves this
 * page itself), and, in Chrome and Edge after a press in the browser's own window, one over Bluetooth. It says so.
 * With `p` or `id` in the address it looks for that printer only.
 */
@Component({
  components: { Setup, SetupWifiSteps, BluetoothSetupDialog },
  metaInfo () {
    return { title: this.$t('app.muon.new_printer.title').toString() }
  }
})
export default class SetupFind extends Vue {
  @Prop({ type: [String, Array], default: '' })
  readonly id!: string | string[]

  @Prop({ type: [String, Array], default: '' })
  readonly p!: string | string[]

  @Prop({ type: [String, Array], default: '' })
  readonly from!: string | string[]

  looking = true
  started = false
  route: SetupRoute | null = null
  several: LanPrinter[] = []
  /** The printer this page picked, when the address named none. */
  picked = ''
  btPrinter: NearbyPrinter | null = null
  btOpen = false
  btNote = ''

  private lookup: AbortController | null = null

  private first (value: string | string[]): string {
    return ((Array.isArray(value) ? value[0] : value) ?? '').trim()
  }

  get printerServed (): boolean {
    return this.first(this.from) === 'hotspot' || window.location.hostname === HOTSPOT_ADDRESS || !hostedPage()
  }

  get endpointPrefix (): string {
    const p = this.first(this.p).toLowerCase()
    return ENDPOINT_PREFIX.test(p) ? p : ''
  }

  /** Which printer is looked for: a suffix, the start of an EndpointId, or '' for any. */
  get asked (): string {
    return this.first(this.id) || this.endpointPrefix || this.picked
  }

  get bluetoothHere (): boolean {
    return bluetoothSupport().supported
  }

  get client (): SetupClient {
    return setupClientFor(this.route)
  }

  heardNow (): NearbyPrinter | null {
    return this.asked ? bluetoothPrinterFor(this.asked) : null
  }

  /** Bluetooth, when this printer is heard right now (KAN-12698). A secure name would already be the route. */
  get encryptedWays (): EncryptedWay[] {
    if (this.route?.kind !== 'lan' || !this.client.sendsPlain?.()) return []
    return this.heardNow() ? [{ id: 'bluetooth', label: USE_BLUETOOTH }] : []
  }

  /** Who answers where the password would go. */
  checkPrinter = async (): Promise<'match' | 'mismatch' | 'unknown'> => {
    if (this.route?.kind !== 'lan') return 'unknown'
    const there = await readPrinterIdentity(this.route.origin, { fetchImpl: (url, init) => lanFetch(url, { ...init, redirect: 'error' }) })
    if (!there.suffix) return 'unknown'
    return isAsked(this.asked, there) ? 'match' : 'mismatch'
  }

  created () {
    if (!this.printerServed) return this.look()
  }

  async look () {
    this.lookup?.abort()
    const lookup = this.lookup = new AbortController()
    this.looking = true
    this.several = []
    this.btNote = ''
    try {
      if (!this.asked) {
        await refreshCloudNearby().catch(() => undefined)
        await discoverPrinters(false, { nearby: false }).catch(() => undefined)
        if (lookup.signal.aborted) return
        const unset = discoveryState.found.filter(isUnset).filter(printer => !!printer.endpointId)
        if (unset.length > 1) {
          this.several = unset
          return
        }
        if (unset.length === 1) this.picked = unset[0].endpointId!.slice(0, 16)
      }
      // With nothing to look for, only Bluetooth is left, and that takes a press.
      const route: SetupRoute = this.asked ? await resolveSetupRoute(this.asked, lookup.signal) : { kind: 'none' }
      if (lookup.signal.aborted) return
      this.route = route
      if (route.kind === 'lan') this.begin()
      else if (route.kind === 'bluetooth' && route.printer) await this.startBluetooth(route.printer)
    } finally {
      if (!lookup.signal.aborted) this.looking = false
    }
  }

  choose (printer: LanPrinter) {
    this.picked = printer.endpointId!.slice(0, 16)
    return this.look()
  }

  private begin () {
    this.started = true
    this.client.start()
  }

  /** From the click (the browser's chooser needs one): the printer heard already, or the one the person picks. */
  async startBluetooth (heard: NearbyPrinter | null) {
    this.btNote = ''
    const printer = heard ?? await lookNearby()
    if (!printer) return
    // By its name here; by its EndpointId the dialog checks once connected.
    const wanted = this.first(this.id).toLowerCase()
    const named = suffixOf(printer.localName) || suffixOf(printer.display)
    if (wanted && named !== wanted) {
      this.btNote = this.$t('app.muon.new_printer.mismatch', { link: wanted.toUpperCase(), printer: named.toUpperCase() || '?' }).toString()
      return
    }
    this.btPrinter = printer
    this.btOpen = true
  }

  onBluetoothFinished () {
    this.btOpen = false
    window.location.assign('/')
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
.setup-find {
  min-height: 100vh;
  color: var(--m3d-text);
}

.setup-find__top {
  display: flex;
  justify-content: center;
  padding: 20px 16px 8px;
}

.setup-find__body {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 12px;
  max-width: 440px;
  margin: 0 auto;
  padding: 32px 20px;
  text-align: center;
}

.setup-find__title {
  margin: 0 0 8px;
  font-size: 24px;
  line-height: 32px;
}

.setup-find__doing {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  color: var(--m3d-text-muted);
}

.setup-find__main {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  min-height: 52px;
  font-size: 16px;
  text-decoration: none;
}

.setup-find__note {
  margin: 0;
  color: var(--m3d-text-muted);

  &.is-boxed {
    padding: 12px 16px;
    border: 1px solid var(--m3d-border);
    border-radius: 12px;
    color: var(--m3d-text);
  }
}

.setup-find__checks {
  margin: 0;
  color: var(--m3d-text-muted);
  font-size: var(--m3d-text-sm);
  line-height: 22px;
  text-align: left;
}

.setup-find__walk {
  text-align: left;
}

.setup-find__back {
  display: inline-flex;
  align-self: center;
  align-items: center;
  min-height: 44px;
  margin-top: 16px;
  font-size: var(--m3d-text-sm);
}
</style>
