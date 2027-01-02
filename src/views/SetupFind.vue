<template>
  <main
    v-setup-page
    class="setup-find"
    @keydown.esc="close"
  >
    <header>
      <span class="muon-wordmark">MUON3D</span>
      <button
        type="button"
        class="close"
        :aria-label="$t('app.muon.setup.scan.close').toString()"
        @click="close"
      >
        <span aria-hidden="true">×</span>
      </button>
    </header>
    <div
      class="stage"
      aria-hidden="true"
      :class="{ hotspot }"
    >
      <!-- Map the screen to the three corners of each still. -->
      <svg viewBox="0 0 1000 1000">
        <g
          :transform="screenPosition"
          fill="#f4f6f6"
          text-anchor="middle"
        >
          <text
            x="50"
            y="50"
            font-size="12"
            font-weight="700"
          >MUON3D</text>
          <text
            x="50"
            y="65"
            font-size="8"
          >{{ $t(hotspot ? 'app.muon.setup.scan.screen_wifi' : 'app.muon.setup.scan.screen_idle') }}</text>
        </g>
      </svg>
    </div>
    <section aria-live="polite">
      <h1
        ref="heading"
        tabindex="-1"
        @keydown.enter.prevent="primary"
      >
        {{ title }}
      </h1>
      <template v-if="browsing">
        <p
          v-if="problem"
          :role="problem === 'closed' ? 'status' : 'alert'"
        >
          {{ $t(`app.muon.setup.scan.${problem}`) }}
        </p>
        <p v-if="choosing">
          {{ $t('app.muon.setup.scan.bluetooth') }}
        </p>
        <p v-else-if="checking">
          {{ $t('app.muon.setup.scan.checking') }}
        </p>
        <template v-else>
          <template v-if="choices.length > 1">
            <button
              v-for="printer in choices"
              :key="printer.id"
              type="button"
              class="choice"
              data-tid="setup-choice"
              @click="choose(printer)"
            >
              {{ label(printer) }}
            </button>
          </template>
          <button
            v-if="target"
            type="button"
            class="main"
            data-tid="setup-network"
            @click="choose(target)"
          >
            {{ proven ? $t('app.muon.setup.scan.network') : $t('app.muon.setup.scan.network_named', { printer: label(target) }) }}
          </button>
          <button
            v-if="problem"
            type="button"
            :class="{ main: !target }"
            data-tid="setup-retry"
            @click="start"
          >
            {{ $t('app.muon.setup.scan.retry') }}
          </button>
          <h2>{{ $t('app.muon.setup.scan.wifi') }}</h2>
          <hotspot-steps :hint="hint" />
        </template>
      </template>
      <button
        v-if="!browsing && !mobile"
        type="button"
        class="main"
        data-tid="setup-browser"
        @click="start"
      >
        {{ $t('app.muon.setup.scan.browser') }}
      </button>
      <a
        ref="app"
        :href="link"
        :class="!browsing && mobile ? 'main' : 'quiet'"
        @click="tryApp"
      >{{ $t(browsing ? 'app.muon.setup.scan.instead' : 'app.muon.setup.scan.app') }}</a>
      <div
        v-if="offerStore"
        class="store"
      >
        <p>{{ $t('app.muon.setup.scan.missing') }}</p>
        <a
          v-if="store"
          :href="store"
        >{{ $t('app.muon.setup.scan.get') }}</a>
        <p v-else>
          {{ $t('app.muon.setup.scan.soon') }}
          {{ $t('app.muon.setup.scan.continue') }}
        </p>
      </div>
      <button
        v-if="!browsing && mobile"
        type="button"
        data-tid="setup-browser"
        @click="start"
      >
        {{ $t('app.muon.setup.scan.browser') }}
      </button>
    </section>
    <bluetooth-setup-dialog
      v-if="printer"
      v-model="open"
      :printer="printer"
      :wanted="wanted"
      @another="onDiffered(printer)"
      @differed="onDiffered"
      @finished="close"
    />
  </main>
</template>

<script lang="ts">
import { Component, Vue, Watch } from 'vue-property-decorator'
import BluetoothSetupDialog from '@/components/muon-ble/BluetoothSetupDialog.vue'
import { setupPage } from '@/components/muon-setup/setup-page'
import HotspotSteps from '@/components/muon-setup/HotspotSteps.vue'
import { heardRecently } from '@/services/muon-ble/heard'
import { lookNearby, nearbyState, type NearbyPrinter } from '@/services/muon-ble/nearby'
import { bluetoothAvailable, bluetoothSupport } from '@/services/muon-ble/webBluetooth'
import { discoveryState, refreshCloudNearby } from '@/services/muon-cloud/discovery'
import { thisDevice } from '@/services/muon-setup/device'
import { findNewPrinters, type SetupTarget } from '@/services/muon-setup/find'
import { addPrinterLink, appStores, scanCode, setupName } from '@/services/muon-setup/scan'
import { noteFoundNew, suffixOf } from '@/services/muon-setup/waiting'
import i18n from '@/plugins/i18n'
import words from '@/locales/setup-code/en.yaml'

// Only somebody with the printer's code opens this page, so its words come with it and not with every first page.
i18n.mergeLocaleMessage('en', words)

@Component({ directives: { setupPage }, components: { BluetoothSetupDialog, HotspotSteps } })
export default class SetupFind extends Vue {
  device = thisDevice()
  mobile = ['iphone', 'ipad', 'android'].includes(this.device)
  store = this.device === 'android' ? appStores.android : this.mobile ? appStores.ios : ''
  offerStore = false
  browsing = false
  choices: SetupTarget[] = []
  checking = false
  choosing = false
  problem: '' | 'different' | 'off' | 'refused' | 'lost' | 'closed' = ''
  printer: NearbyPrinter | null = null
  wanted = ''
  open = false
  private lookup: AbortController | null = null
  private timer: number | null = null

  get code () { return scanCode(this.$route.query) }
  get link () { return addPrinterLink(this.code) }
  get screenPosition () {
    if (!this.hotspot) return 'matrix(.805 .26 -.911 .251 314.1 634.4)'
    // The printer uses the knob close-up. Its screen spans 32% by 10.65% of the square.
    return import.meta.env.PRINTER_ZIP ? 'matrix(3.209 0 0 1.065 339.55 333.7)' : 'matrix(1.053 .233 -.474 .586 279.1 647)'
  }

  get hotspot () { return this.browsing && !this.choosing }
  get target () { return this.choices.length === 1 ? this.choices[0] : null }

  /** The one answer on this network, where it has the id in the code. Any other is nobody's until the person chooses it. */
  get proven () { return this.code.p ? this.target : null }

  /** Devices that turned out to be another printer: chosen again they may be, by themselves they are no more. */
  differed: string[] = []

  onDiffered (printer: NearbyPrinter) {
    this.problem = 'different'
    if (printer.endpointId) this.differed.push(printer.endpointId)
  }

  get heard () {
    const { p, id } = this.code
    if (!p && !id) return null
    const matches = nearbyState.printers.filter(printer =>
      heardRecently(printer, nearbyState.now) && this.matches(printer) && !this.differed.includes(printer.endpointId!))
    return matches.length === 1 ? matches[0] : null
  }

  private suffixOfHeard (printer: NearbyPrinter) {
    return suffixOf(printer.localName) || suffixOf(printer.display)
  }

  private matches (printer: NearbyPrinter) {
    const { p, id } = this.code
    const endpoint = printer.endpointId?.toLowerCase() ?? ''
    const suffix = this.suffixOfHeard(printer)
    return /^[0-9a-f]{64}$/.test(endpoint) && endpoint.startsWith(p) && (!id || id === suffix)
  }

  // On arrival use only an identity already checked here. No discovery until the browser choice.
  // The name comes with the id in the code, or not at all.
  get knownName () {
    const { p, id } = this.code
    if (!p) return ''
    if (this.proven) return setupName(this.proven.name, this.proven.suffix)
    if (this.heard) return setupName(this.heard.display || this.heard.localName, this.suffixOfHeard(this.heard))
    const matches = discoveryState.cloud.filter(row => !row.linked && row.access !== 'locked' &&
      row.access !== 'yours' && row.identityCheck === 'answered' &&
      (row.setup === 'new' || row.setup === 'in_progress') && row.printerId.toLowerCase().startsWith(p) &&
      (!id || suffixOf(row.name) === id))
    return matches.length === 1 ? setupName(matches[0].name, id || suffixOf(matches[0].name)) : ''
  }

  get title () {
    if (this.choices.length > 1 && !this.choosing) return this.$t('app.muon.setup.scan.nearby')
    return this.knownName ? this.$t('app.muon.setup.title', { name: this.knownName }) : this.$t('app.muon.setup.scan.title')
  }

  /** The Wi-Fi's name as far as it is known: whole from the network, and from the code or Bluetooth its four characters. */
  get hint () {
    const { p, id } = this.code
    if (this.proven) return this.knownName ? `${this.knownName}-${this.proven.suffix}` : this.proven.suffix
    return id || (p && this.heard ? this.suffixOfHeard(this.heard) : '')
  }

  label (printer: SetupTarget) {
    const name = setupName(printer.name, printer.suffix)
    const id = printer.suffix.toUpperCase()
    return name ? this.$t('app.muon.setup.scan.choice', { name, id }) : this.$t('app.muon.setup.scan.choice_unnamed', { id })
  }

  mounted () {
    document.addEventListener('visibilitychange', this.visibility)
    window.addEventListener('pagehide', this.cancelOffer)
    this.focusHeading()
  }

  visibility () {
    if (document.hidden) this.cancelOffer()
  }

  cancelOffer () {
    if (this.timer !== null) window.clearTimeout(this.timer)
    this.timer = null
    this.offerStore = false
  }

  tryApp () {
    this.cancelOffer()
    this.timer = window.setTimeout(() => { this.offerStore = !document.hidden }, 1500)
  }

  focusHeading () {
    this.$nextTick(() => {
      if (!this.open) (this.$refs.heading as HTMLElement | undefined)?.focus()
    })
  }

  primary () {
    if (!this.browsing && this.mobile) (this.$refs.app as HTMLAnchorElement).click()
    else if (this.target) this.choose(this.target)
    else if (!this.browsing || this.problem) this.start()
  }

  start () {
    // A retry always gives the person a new choice, even if the last device is still nearby.
    const heard = this.browsing ? null : this.heard
    this.reset()
    this.browsing = true
    const { signal } = this.lookup = new AbortController()
    // requestDevice needs the click, before any awaited permission or network check.
    if (bluetoothSupport().supported) this.bluetooth(signal, heard)
    this.look(signal)
    this.focusHeading()
  }

  async bluetooth (signal: AbortSignal, heard: NearbyPrinter | null) {
    this.choosing = true
    const { p } = this.code
    const picked = heard ?? await lookNearby(p ? { endpointId: p } : undefined).catch(() => null)
    if (signal.aborted) return
    if (!picked) {
      const available = await bluetoothAvailable()
      if (signal.aborted) return
      this.problem = available === false || (available === null && nearbyState.radio === 'off') ? 'off' : 'refused'
    } else if (!this.matches(picked)) {
      this.problem = 'different'
    } else {
      this.wanted = picked.endpointId!.toLowerCase()
      this.printer = picked
      this.open = true
    }
    this.choosing = false
  }

  @Watch('open')
  onDialog (open: boolean) {
    if (open || !this.browsing) return
    // Let the dialog see the close and release its claim before unmounting.
    this.$nextTick(() => { if (!this.open) this.printer = null })
    if (!this.problem) this.problem = 'closed'
    this.focusHeading()
  }

  async look (signal: AbortSignal) {
    const { p, id } = this.code
    try {
      await refreshCloudNearby()
      if (signal.aborted) return
      const found = await findNewPrinters(p, signal, id)
      if (!signal.aborted) this.choices = found.filter(target => target.suffix)
    } catch {
      // The printer's own Wi-Fi remains available when discovery fails.
    }
  }

  async choose (target: SetupTarget) {
    const signal = this.lookup?.signal
    if (!signal || this.checking || !this.choices.includes(target)) return
    this.checking = true
    const [current] = await findNewPrinters(target.id, signal).catch(() => [])
    if (signal.aborted) return
    this.checking = false
    if (current?.id !== target.id || current.origin !== target.origin || current.name !== target.name ||
        current.suffix !== target.suffix || !/^[0-9a-f]{4}$/.test(current.suffix)) {
      this.choices = []
      this.problem = 'lost'
      this.focusHeading()
      return
    }
    noteFoundNew(current.origin, current.suffix, current.id)
    this.$router.push({ path: `/printers/new/${current.suffix}`, query: { p: current.id } }).catch(() => undefined)
  }

  close () {
    this.$router.push('/').catch(() => undefined)
  }

  @Watch('$route.fullPath')
  reset () {
    this.lookup?.abort()
    this.cancelOffer()
    this.browsing = false
    this.checking = false
    this.choosing = false
    this.open = false
    this.printer = null
    this.problem = ''
    this.choices = []
  }

  beforeDestroy () {
    this.reset()
    document.removeEventListener('visibilitychange', this.visibility)
    window.removeEventListener('pagehide', this.cancelOffer)
  }
}
</script>

<style lang="scss" scoped>
.setup-find {
  --accent: #80d6d1;
  --muted: #a1adaf;
  --ink: #f4f6f6;
  --on-accent: #04110f;

  position: fixed;
  inset: 0;
  overflow: auto;
  display: grid;
  grid-template-rows: auto minmax(10rem, 1fr) auto;
  grid-template-columns: minmax(0, 1fr);
  color: var(--ink);
  background: #07090a;
  overflow-wrap: anywhere;
  font: 1rem/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, sans-serif;

  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 12px 20px;
    color: #f4f6f6;
  }

  .muon-wordmark { color: inherit; font-size: 0.8rem; }
  .stage {
    position: relative;
    background: url('../assets/m1/find.avif') center / contain no-repeat;
    pointer-events: none;
  }
  .stage svg { position: absolute; inset: 0; width: 100%; height: 100%; mix-blend-mode: screen; }
  .stage.hotspot { background-image: url('../assets/m1/hot.avif'); }

  section {
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 0.75rem;
    min-width: 0;
    padding: 24px clamp(16px, 5vw, 24px) max(30px, env(safe-area-inset-bottom));
    border-radius: 28px 28px 0 0;
  }

  h1, h2, p { margin: 0; }
  h1 {
    margin-bottom: 0.65rem;
    font-size: 2rem;
    line-height: 1.08;
    letter-spacing: -0.03em;
    text-align: center;
    text-wrap: balance;
  }
  // Where the reading starts when the page opens (tabindex -1, never tabbed to): no ring, or it reads as a field.
  h1[tabindex]:focus, h1[tabindex]:focus-visible { outline: none; }
  h2 { font-size: 1.15rem; }
  p { color: var(--muted); }
  [role="alert"] { color: var(--ink); }
  .store { text-align: center; }

  section > a, button, .store a {
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: 44px;
    font-weight: 600;
    color: inherit;
    text-align: center;
    text-decoration: none;
    cursor: pointer;
    white-space: normal;
  }
  .store a { color: var(--accent); text-decoration: underline; }
  section .quiet { font-size: 0.95rem; color: var(--muted); }
  section .main {
    background: var(--accent);
    color: var(--on-accent);
    border-radius: 99px;
    min-height: 54px;
    padding: 0.7rem 1.4rem;
    font-size: 1.0625rem;
    text-wrap: balance;
  }
  .choice { border-bottom: 1px solid var(--muted); justify-content: flex-start; }
  .close {
    width: 44px;
    background: rgba(255, 255, 255, 0.08);
    font-size: 1.5rem;
    font-weight: 400;
    border-radius: 50%;
    color: inherit;
  }
  a:focus-visible, button:focus-visible { outline: 2px solid currentColor; outline-offset: 3px; }
  section .main:focus-visible { outline-color: var(--accent); }

  @media (prefers-reduced-motion: no-preference) {
    section { animation: arrive 0.7s cubic-bezier(.16, 1, .3, 1); }
    button, a { transition: transform 0.3s; }
    button:active, a:active { transform: scale(0.97); }
  }

  @media (max-width: 340px), (max-height: 700px) {
    h1 { font-size: 1.6875rem; }
    section { padding-top: 16px; gap: 0.5rem; }
  }

  @media (min-width: 900px) and (orientation: landscape) {
    grid-template: "stage words" 1fr / minmax(0, 1fr) minmax(392px, 42vw);
    padding: 16px;
    header { position: absolute; inset: 0 0 auto; padding: 26px 40px; z-index: 1; pointer-events: none; }
    .stage { grid-area: stage; width: min(108%, 1090px); justify-self: center; }
    section {
      grid-area: words;
      padding: 5rem max(16px, (100% - clamp(360px, 33vw, 560px)) / 2);
      border-radius: 30px;
    }
    h1 { font-size: clamp(2.5rem, 3.6vw, 3.25rem); text-align: left; }
    .close { pointer-events: auto; }
  }
}

.theme--light .setup-find {
  --accent: #1e7f79;
  --ink: #0f1719;
  --muted: #586467;
  --on-accent: white;
  section { background: #f6f7f7; }
  @media (min-width: 900px) and (orientation: landscape) {
    .close { color: var(--ink); background: rgba(0, 0, 0, 0.07); }
  }
}

@keyframes arrive {
  from { opacity: 0; transform: translateY(16px); }
}
</style>
