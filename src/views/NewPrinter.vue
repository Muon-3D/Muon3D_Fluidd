<template>
  <div
    class="new-printer"
    data-tid="new-printer"
  >
    <header class="new-printer__top">
      <span class="muon-wordmark">MUON3D</span>
    </header>

    <main class="new-printer__body">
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

        <a
          v-if="complete && identityMatches"
          class="lib-btn lib-btn--pri new-printer__main"
          :href="printerUrl"
          data-tid="new-printer-open"
        >{{ $t('app.muon.setup.open', { name: printerName }) }}</a>
        <button
          v-else-if="!mismatch"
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
          class="new-printer__note"
          data-tid="new-printer-app"
        >
          {{ appLine }}
        </p>

      <a
        class="new-printer__back"
        data-tid="new-printer-not-now"
        href="/"
      >{{ $t('app.muon.new_printer.not_now') }}</a>
    </main>

  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import AppQrCode from '@/components/ui/AppQrCode.vue'
import { HOTSPOT_ADDRESS, setupClient } from '@/services/muon-setup/client'
import { ENDPOINT_PREFIX, hostedPage, isAsked, readPrinterIdentity, type PrinterIdentity } from '@/services/muon-setup/route'
import { setupState } from '@/services/muon-setup/state'
import { holderName, thisDevice } from '@/services/muon-setup/device'
import { hasAppSetup } from '@/services/muon-setup/types'
import { APP_STORES } from '@/services/suite/app-links'

/** The address people see; it forwards to this page. */
const SETUP_PAGE_URL = 'https://muon3d.com/setup'

/**
 * The door behind the printer's QR code (KAN-13103): get the app, or "Set up here". One page for /setup, /new?p={16
 * hex of the EndpointId} and /printers/new/{4-hex suffix} (KAN-9303), on hosted Control and on the printer's own
 * Wi-Fi alike. It needs no file from outside the build. "Set up here" goes to /setup/find.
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
  components: { AppQrCode },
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

  /** Who served this page, on the printer's own origin: null until it said, or on hosted Control. */
  own: PrinterIdentity | null = null

  /** The look at the printer is still going: the button waits for it. */
  checking = false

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

  get viaHotspot (): boolean {
    return this.first(this.from) === 'hotspot' || window.location.hostname === HOTSPOT_ADDRESS
  }

  get printerServed (): boolean {
    return this.viaHotspot || !hostedPage()
  }

  get serial (): string {
    return this.id.trim().toUpperCase()
  }

  /** The link is for another printer than the one that served this page. Unknown is not another. */
  get mismatch (): boolean {
    if (!this.asked || !this.own) return false
    const known = ENDPOINT_PREFIX.test(this.asked) ? this.own.endpointId : this.own.suffix
    return known !== '' && !isAsked(this.asked, this.own)
  }

  get mismatchText (): string {
    return this.serial
      ? this.$t('app.muon.new_printer.mismatch', { link: this.serial, printer: this.own?.suffix.toUpperCase() ?? '' }).toString()
      : this.$t('app.muon.new_printer.mismatch_link').toString()
  }

  /** The printer answered, and it is the one this link is for. */
  get identityMatches (): boolean {
    if (!this.own || this.mismatch) return false
    return !this.asked || this.own.suffix !== ''
  }

  get complete (): boolean {
    return setupState.state?.state === 'complete'
  }

  get printerName (): string {
    return setupState.state?.printer?.name ?? this.serial
  }

  /** "Walnut · 8987" once the printer said so; the link's own four digits before. */
  get printerLabel (): string {
    return setupState.state?.printer?.display ?? (this.serial ? this.$t('app.muon.new_printer.serial', { id: this.serial }).toString() : '')
  }

  /** The printer's own page: a plain link that loads Control fresh. */
  get printerUrl (): string {
    return new URL(import.meta.env.BASE_URL || '/', window.location.href).href
  }

  /** Another device is setting it up right now (`app_setup`): who. */
  get heldBy (): string {
    const state = setupState.state
    const driver = state?.driver
    if (!hasAppSetup(state) || !driver || driver.lapsed || driver.kind === 'panel' || driver.client_id === setupState.local.clientId) return ''
    return holderName(driver)
  }

  private get platform (): 'ios' | 'android' | 'computer' {
    const device = thisDevice()
    if (device === 'iphone' || device === 'ipad') return 'ios'
    return device === 'android' ? 'android' : 'computer'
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
    return this.endpointPrefix ? `${SETUP_PAGE_URL}?p=${this.endpointPrefix}` : SETUP_PAGE_URL
  }

  get appLine (): string {
    if (!this.inStores) return this.$t('app.muon.new_printer.app.coming').toString()
    return this.$t(`app.muon.new_printer.app.${this.viaHotspot ? 'offline' : 'open'}`).toString()
  }

  created () {
    // This tab was already setting up (a captive window that reloaded): go back to the steps.
    if (setupState.local.droveSetup && this.printerServed) return this.start()
    return this.look()
  }

  /** On the printer's own origin: who is it, and is it set up, or held, already? Hosted Control looks on /setup/find. */
  async look () {
    if (!this.printerServed) return
    const lookup = this.lookup = new AbortController()
    this.checking = true
    const own = await readPrinterIdentity('', { signal: lookup.signal })
    if (lookup.signal.aborted) return
    this.own = own
    this.checking = false
    Promise.resolve(setupClient().get()).catch(() => null)
  }

  start () {
    const query: Record<string, string> = {}
    if (this.id) query.id = this.id.trim()
    if (this.endpointPrefix) query.p = this.endpointPrefix
    if (this.first(this.from)) query.from = this.first(this.from)
    return this.$router.push({ path: '/setup/find', query }).catch(() => undefined)
  }

  beforeDestroy () {
    this.lookup?.abort()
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
