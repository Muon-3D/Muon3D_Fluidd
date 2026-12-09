<template>
  <div>
    <dialog
      ref="dialog"
      class="fp"
      role="dialog"
      aria-modal="true"
      aria-labelledby="fp-title"
      :data-tid="opener ? 'find-printer-dialog' : undefined"
      :style="top ? { '--fp-top': top } : undefined"
      @cancel.prevent="close"
      @click.self="onOutside"
      @keydown.tab="trapTab"
      @keydown.stop
    >
      <header>
        <button
          class="fp__back"
          type="button"
          data-tid="find-back"
          @click="close"
        >
          <span aria-hidden="true">‹</span> Printers
        </button>
        <button
          ref="close"
          class="fp__close"
          type="button"
          aria-label="Close"
          @click="close"
        >
          <frame-icon name="x" />
        </button>
        <h2 id="fp-title">
          Don’t see your printer?
        </h2>
        <p class="fp__intro">
          Control looks for M1 printers over Bluetooth and on this network. Work down the list, then search again.
        </p>
      </header>

      <div
        class="fp__status"
        :class="{ 'fp__status--found': searchState.phase === 'found' }"
        data-tid="find-status"
        role="status"
        aria-live="polite"
      >
        <template v-if="searchState.phase === 'found'">
          <div
            v-for="result in searchState.results"
            :key="result.key"
            class="fp__row fp__result"
          >
            <printer-still size="row" />
            <div class="fp__summary">
              <div
                class="fp__status-title fp__name"
                :title="result.name"
              >
                Found {{ result.name }}
              </div>
              <div class="fp__detail">
                {{ result.route === 'bluetooth' ? 'Nearby over Bluetooth' : 'On this network' }} · <span aria-hidden="true">{{ result.relative }}</span>
              </div>
            </div>
            <button
              type="button"
              class="fp__button fp__button--primary"
              :data-tid="`find-connect-${result.key}`"
              @click="connectFound(result)"
            >
              Connect
            </button>
          </div>
        </template>
        <div
          v-else
          class="fp__row"
        >
          <frame-icon
            name="radar"
            class="fp__radar"
            :class="{ 'fp__radar--scan': scanning }"
          />
          <div class="fp__summary">
            <div class="fp__status-title">
              {{ scanning ? 'Searching nearby and on this network…' : 'Nothing found yet' }}
            </div>
            <!-- The live region says "Searching…" or "Nothing found yet"; the seconds and "N s ago" are not read out, an error is. -->
            <div
              class="fp__detail"
              :class="{ 'fp__error': chooserError }"
              :aria-hidden="chooserError ? undefined : 'true'"
            >
              {{ chooserError || searchDetail }}
            </div>
            <div
              v-if="scanning"
              class="fp__progress"
              aria-hidden="true"
            />
          </div>
          <div class="fp__actions">
            <button
              v-if="scanning"
              type="button"
              class="fp__button"
              aria-disabled="true"
              tabindex="-1"
            >
              Searching…
            </button>
            <template v-else>
              <a
                v-if="getApp"
                :href="appUrl"
                target="_blank"
                rel="noopener"
                class="fp__button"
                data-tid="find-get-app"
              >Get the Muon3D app</a>
              <button
                v-else
                type="button"
                class="fp__button"
                data-tid="find-search-bt"
                :aria-disabled="unavailableReason || choosing ? 'true' : undefined"
                :title="unavailableReason || undefined"
                :aria-describedby="unavailableReason ? 'fp-bt-unavailable' : undefined"
                @click="choose"
              >
                <frame-icon
                  name="bt"
                  small
                />
                Search over Bluetooth
              </button>
              <span
                v-if="unavailableReason && !getApp"
                id="fp-bt-unavailable"
                class="fp__reason"
                data-tid="find-bt-reason"
              >{{ unavailableReason }}</span>
              <button
                type="button"
                class="fp__button fp__button--primary"
                data-tid="find-search-again"
                @click="restartSearch"
              >
                Search again
              </button>
            </template>
          </div>
        </div>
      </div>

      <ol
        class="fp__checks"
        :class="{ 'fp__checks--found': searchState.phase === 'found' }"
        data-tid="find-checks"
      >
        <li
          v-for="(check, index) in checks"
          :key="check.icon"
          class="fp__check"
        >
          <span class="fp__tile"><frame-icon :name="check.icon" /></span>
          <div class="fp__check-copy">
            <h3>
              <span aria-hidden="true">{{ index + 1 }}</span>{{ check.title }}
            </h3>
            <p>{{ check.line }}</p>
            <printer-still
              v-if="index === 0"
              size="row"
              class="fp__still"
            />
            <div
              v-if="index === 1"
              class="fp__extra"
            >
              <span
                v-for="browser in ['Chrome', 'Edge', 'Safari']"
                :key="browser"
                class="fp__chip"
                :class="{ 'fp__chip--ok': browser !== 'Safari' }"
              >
                <frame-icon
                  :name="browser === 'Safari' ? 'x' : 'check'"
                  small
                />{{ browser }}
              </span>
              <a
                :href="appUrl"
                target="_blank"
                rel="noopener"
              >Get the app</a>
            </div>
            <button
              v-if="index === 3 && onPrintersPage"
              type="button"
              class="fp__link"
              data-tid="find-scan"
              @click="scan"
            >
              Scan for printers
            </button>
            <template v-if="index === 4">
              <form
                class="fp__extra"
                @submit.prevent="checkAddress"
              >
                <input
                  v-model.trim="address"
                  type="text"
                  placeholder="192.168.1.42"
                  aria-label="Printer address"
                  data-tid="find-address"
                  autocapitalize="none"
                  spellcheck="false"
                  required
                >
                <button
                  type="submit"
                  class="fp__button"
                  data-tid="find-address-connect"
                  :disabled="addressFlow?.verifying"
                >
                  {{ addressFlow?.verifying ? 'Checking…' : 'Connect' }}
                </button>
              </form>
              <div
                v-if="addressStatus"
                class="fp__address-error"
                role="alert"
              >
                <strong>{{ addressStatus.title }}</strong>
                <p v-if="addressStatus.detail">
                  {{ addressStatus.detail }}
                </p>
                <!-- The legacy address checker escapes interpolated values in its help links. -->
                <!-- eslint-disable-next-line vue/no-v-html -->
                <p
                  v-else-if="addressStatus.html"
                  v-html="addressStatus.html"
                />
              </div>
              <button
                type="button"
                class="fp__link"
                data-tid="find-other-brand"
                @click="openOtherBrand"
              >
                Not an M1? Add another brand
              </button>
            </template>
            <a
              v-if="index === 6"
              class="fp__extra"
              :href="hrefOf('/setup')"
              @click="goTo('/setup', $event)"
            >
              Start setup ›
            </a>
          </div>
        </li>
      </ol>

      <footer>
        Still stuck?
        <a
          v-if="localHelp"
          :href="hrefOf(guideRoute)"
          @click="goTo(guideRoute, $event)"
        >
          Troubleshooting guide
        </a>
        <a
          v-else
          :href="docs"
          target="_blank"
          rel="noopener"
        >Troubleshooting guide ↗</a>
        ·
        <a
          v-if="localHelp"
          :href="hrefOf('/help')"
          data-tid="find-contact-support"
          @click="goTo('/help', $event)"
        >
          Contact support
        </a>
        <a
          v-else
          :href="helpUrl"
          target="_blank"
          rel="noopener"
          data-tid="find-contact-support"
        >Contact support</a>
      </footer>
    </dialog>

    <add-instance-dialog
      v-if="addressFlowMounted"
      ref="addressFlow"
      v-model="instanceDialogOpen"
      @resolve="openInstance"
    />
    <bluetooth-setup-dialog
      v-if="setupDialog && setupPrinter"
      v-model="setupDialog"
      :printer="setupPrinter"
      @finished="rescan"
      @pair="pairNearbyPrinter"
    />
    <printer-route-problem
      v-if="routeProblem || askMuonLocal"
      :problem="routeProblem"
      :ask="askMuonLocal"
      @choose="onProblemChoice"
      @cancel="cancelMuonLocal"
    />
  </div>
</template>

<script lang="ts">
import { Component, Mixins, Prop, Watch } from 'vue-property-decorator'
import type { RawLocation } from 'vue-router'
import AddInstanceDialog from '@/components/common/AddInstanceDialog.vue'
import PrinterRouteProblem from '@/components/muon-cloud/PrinterRouteProblem.vue'
import PrinterStill from '@/components/printers/PrinterStill.vue'
import { EventBus } from '@/eventBus'
import { Globals } from '@/globals'
import { HELP_URL } from '@/accounts/services/links'
import PrinterEntriesMixin from '@/mixins/printer-entries'
import { cloudFeatureEnabled } from '@/services/flags'
import { heardRecently } from '@/services/muon-ble/heard'
import { lookNearby, startNearby } from '@/services/muon-ble/nearby'
import { bluetoothSupport } from '@/services/muon-ble/webBluetooth'
import { abortSweep, discoverPrinters } from '@/services/muon-cloud/discovery'
import { hostOf, type DirectoryEntry } from '@/services/muon-cloud/directory'
import { printerHomePath } from '@/services/printer-pages'
import { createFindSearch, type FindResult, type FindState } from '@/services/printers-page/find-search'

const CHECKS = [
  { icon: 'power', title: 'Is it on, at its home screen?', line: 'Wake it and go back to its home screen. It can’t be found from a menu or during an update.' },
  { icon: 'bt', title: 'Bluetooth on, in a browser that can use it', line: 'Chrome and Edge can. Safari and iPhone can’t: use the Muon3D app there.' },
  { icon: 'near', title: 'Within about 10 m', line: 'Bluetooth reaches about 10 m, less through walls and floors. Move closer, then search again.' },
  { icon: 'wifi', title: 'On Wi-Fi? The same network as this device', line: 'Guest and office networks often keep devices apart. Join the printer’s network.' },
  { icon: 'addr', title: 'Try its address', line: 'Type the IP address shown on the printer’s screen, under Settings › Network.' },
  { icon: 'lock', title: 'Locked, or on someone else’s account?', line: 'Printers are open by default. If its owner locked it, they unlock it or remove it from their account.' },
  { icon: 'newp', title: 'New or reset? Set it up', line: 'First-time setup starts its own Wi-Fi hotspot for you to join.' }
]

const INITIAL_SEARCH: FindState<DirectoryEntry> = {
  phase: 'scan', offline: false, elapsed: 0, relative: '', results: []
}

@Component({
  components: {
    AddInstanceDialog,
    BluetoothSetupDialog: () => import('@/components/muon-ble/BluetoothSetupDialog.vue'),
    PrinterRouteProblem,
    PrinterStill
  }
})
export default class FindPrinterDialog extends Mixins(PrinterEntriesMixin) {
  @Prop({ default: null })
  readonly opener!: HTMLElement | null

  readonly checks = CHECKS
  readonly docs = Globals.DOCS_ROOT
  searchState = INITIAL_SEARCH
  chooserError = ''
  choosing = false
  address = ''
  addressFlowMounted = false
  addressFlow: AddInstanceDialog | null = null
  chooserSession = 0
  pushedState = false
  /** On a phone the page sits under the top bar: where that bar ends. */
  top = ''
  layoutQuery: MediaQueryList | null = null
  readonly helpUrl = HELP_URL
  readonly guideRoute = { path: '/help', query: { q: 'find my printer' } }
  stopAddressWatch: (() => void) | null = null
  search: ReturnType<typeof createFindSearch<DirectoryEntry>> | null = null

  mounted () {
    this.search = createFindSearch<DirectoryEntry>({
      online: () => navigator.onLine,
      saved: ({ entry: result }) => [...this.directory.local, ...this.directory.cloud].some(entry =>
        (!!result.endpointId && entry.endpointId?.toLowerCase() === result.endpointId.toLowerCase()) ||
        (!!result.host && entry.saved.some(saved => hostOf(saved.apiUrl) === result.host))),
      network: receive => {
        const stop = this.watchAnswers('network', receive)
        discoverPrinters(true).catch(() => {})
        return () => {
          stop()
          abortSweep()
        }
      },
      nearby: receive => {
        const stop = this.watchAnswers('bluetooth', receive)
        // The Bluetooth listener is shared with the page behind this popup (Printers, the switcher):
        // startNearby is safe to call again, and closing this popup does not stop what it did not own.
        startNearby().catch(() => {})
        return stop
      },
      changed: state => { this.searchState = state }
    })
    this.showFind()
  }

  beforeDestroy () {
    this.unwatchLayout()
    window.removeEventListener('popstate', this.onPopState)
    this.search?.stop()
    this.stopAddressWatch?.()
  }

  @Watch('opener')
  async showFind () {
    const opener = this.opener
    if (!opener) return
    this.address = ''
    this.addressFlow = null
    this.addressFlowMounted = false
    this.instanceDialogOpen = false
    this.restartSearch()
    this.pushPageState()
    this.measureTop()
    this.watchLayout()
    await this.$nextTick()
    const dialog = this.$refs.dialog as HTMLDialogElement | undefined
    if (this.opener !== opener || !dialog) return
    if (!dialog.open) dialog.showModal()
    const close = this.$refs.close as HTMLElement
    // On a phone the page has a Back button in place of the close button.
    const target = close.offsetParent ? close : dialog.querySelector<HTMLElement>('.fp__back')!
    target.focus({ preventScroll: true })
  }

  @Watch('$route.fullPath')
  onRouteChange () {
    if (!this.opener) return
    // Something else is navigating: its entry is already pushed, so the page's marker is only cleared.
    if (this.pushedState && history.state?.findPrinter) history.replaceState({ ...history.state, findPrinter: undefined }, '')
    this.close(false)
  }

  get scanning () {
    return this.searchState.phase === 'scan'
  }

  get searchDetail () {
    if (this.scanning) {
      return this.searchState.offline
        ? 'Bluetooth only · you’re offline'
        : `Bluetooth and Wi-Fi · ${this.searchState.elapsed} s`
    }
    const source = this.searchState.offline ? 'Bluetooth' : 'Bluetooth and this network'
    return `Searched ${source} ${this.searchState.relative}`
  }

  get getApp () {
    const support = bluetoothSupport()
    return !support.supported && (support.reason === 'ios' || support.reason === 'unsupported')
  }

  get unavailableReason () {
    return this.bluetoothWhy?.text ?? ''
  }

  get appUrl () {
    return /Android/i.test(navigator.userAgent)
      ? 'https://play.google.com/store/apps/details?id=com.muon3d.app'
      : 'https://muon3d.com/app'
  }

  get localHelp () {
    return cloudFeatureEnabled('VITE_CONTROL_HELP')
  }

  get addressStatus () {
    const flow = this.addressFlow
    return flow && !flow.verifying && !flow.verified ? flow.status : null
  }

  watchAnswers (route: FindResult<DirectoryEntry>['route'], receive: (result: FindResult<DirectoryEntry>) => void) {
    return this.$watch(() => this.directory.found, (entries: DirectoryEntry[]) => {
      for (const entry of entries) {
        const nearby = entry.nearby ?? entry.row?.nearby
        const network = entry.lan || entry.host
        if (route === 'network' ? !network : !heardRecently(nearby, this.nearby.now)) continue
        const name = route === 'bluetooth' && nearby?.localName.startsWith('muon-')
          ? nearby.localName
          : entry.name
        receive({ key: entry.endpointId?.toLowerCase() ?? entry.key, name, route, entry })
      }
    }, { immediate: true })
  }

  restartSearch () {
    this.chooserError = ''
    this.search?.start()
  }

  async choose () {
    if (this.unavailableReason || this.choosing) return
    const session = ++this.chooserSession
    this.choosing = true
    this.chooserError = ''
    try {
      // The shared chooser reports errors in nearbyState and leaves dismissals quiet.
      await lookNearby()
      if (session === this.chooserSession && this.opener) this.chooserError = this.nearby.error ?? ''
    } finally {
      if (session === this.chooserSession) this.choosing = false
    }
  }

  hrefOf (location: RawLocation) {
    return this.$router.resolve(location).href
  }

  /** Leaves for another page of Control: the phone page's history entry goes first, so Back does not land on it. */
  async goTo (location: RawLocation, event?: MouseEvent) {
    // A new tab, window or download is the browser's own: only a plain click is ours.
    if (event && (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0)) return
    event?.preventDefault()
    await this.popEntry()
    this.close(false)
    this.$router.push(location).catch(() => {})
  }

  /** Pops the entry the phone page pushed, and waits for the browser to have done it. */
  popEntry (): Promise<void> {
    if (!this.pushedState) return Promise.resolve()
    this.pushedState = false
    window.removeEventListener('popstate', this.onPopState)
    if (!history.state?.findPrinter) return Promise.resolve()
    return new Promise(resolve => {
      const done = () => {
        window.removeEventListener('popstate', done)
        window.clearTimeout(timer)
        resolve()
      }
      const timer = window.setTimeout(done, 500)
      window.addEventListener('popstate', done)
      history.back()
    })
  }

  async connectFound (result: FindResult<DirectoryEntry>) {
    await this.popEntry()
    this.close(false)
    const entry = this.directory.found.find(entry =>
      (entry.endpointId?.toLowerCase() ?? entry.key) === result.key) ?? result.entry
    if (result.route === 'bluetooth' && entry.endpointId && entry.row?.action !== 'set-up') {
      this.connectOverBluetooth(entry, entry.nearby ?? entry.row?.nearby)
    } else {
      this.openFoundEntry(entry)
    }
  }

  afterOpen () {
    this.$router.push(printerHomePath()).catch(() => {})
  }

  async checkAddress () {
    // Reuse the Add instance dialog's
    // checker and submission, including its foreign-printer and CORS handling.
    this.addressFlowMounted = true
    await this.$nextTick()
    const flow = this.$refs.addressFlow as AddInstanceDialog | undefined
    if (!this.opener || !flow || flow.verifying) return
    if (!this.addressFlow) {
      this.addressFlow = flow
      this.stopAddressWatch = flow.$watch('outcome', async () => {
        if (!this.opener || !flow.verified) return
        const foreign = flow.outcome === 'klipper'
        await this.popEntry()
        if (!this.opener) return
        this.close(false)
        flow.submit()
        this.instanceDialogOpen = foreign
      })
    }
    if (flow.url === this.address) flow.retry()
    else flow.url = this.address
  }

  /** The scan's results are drawn by the Printers page, so the button is offered only where they would show. */
  get onPrintersPage () {
    return this.$route?.name === 'Printers'
  }

  /** The scan runs on the Printers page behind this popup (its results and notices are that page's). */
  scan () {
    // The event is handled in this same call, from the click: the Bluetooth chooser needs the gesture.
    EventBus.bus.$emit('scan-printers')
    this.close()
  }

  /** Other brands and by-name entry: the full address dialog, which sits under this popup, so this closes first. */
  async openOtherBrand () {
    this.addressFlowMounted = true
    await this.$nextTick()
    this.close()
    this.instanceDialogOpen = true
  }

  /** On a phone this is a page, so the browser's Back closes it: open pushes one history state, closing pops it. */
  isPhone () {
    return window.matchMedia('(max-width: 599px)').matches
  }

  /** Where the top bar ends, for the phone page to sit under. */
  measureTop () {
    const bar = document.querySelector<HTMLElement>('.app-header')
    this.top = this.isPhone() && bar ? `${Math.max(0, Math.round(bar.getBoundingClientRect().bottom))}px` : ''
  }

  /** While open, a resize or a change between phone and desktop moves the offset and the history entry with it. */
  watchLayout () {
    this.unwatchLayout()
    this.layoutQuery = window.matchMedia('(max-width: 599px)')
    this.layoutQuery.addEventListener('change', this.onLayout)
    window.addEventListener('resize', this.onLayout)
  }

  unwatchLayout () {
    this.layoutQuery?.removeEventListener('change', this.onLayout)
    this.layoutQuery = null
    window.removeEventListener('resize', this.onLayout)
  }

  onLayout () {
    if (!this.opener) return
    this.measureTop()
    const phone = this.isPhone()
    if (phone && !this.pushedState) {
      this.pushPageState()
    } else if (!phone && this.pushedState) {
      // No longer a page: its history entry goes too.
      this.pushedState = false
      window.removeEventListener('popstate', this.onPopState)
      if (history.state?.findPrinter) history.back()
    }
  }

  pushPageState () {
    if (this.pushedState || !this.isPhone()) return
    history.pushState({ ...history.state, findPrinter: true }, '')
    this.pushedState = true
    window.addEventListener('popstate', this.onPopState)
  }

  onPopState () {
    // Back already popped the state.
    this.pushedState = false
    window.removeEventListener('popstate', this.onPopState)
    this.close(false)
  }

  /** `pop` is false when something else is moving the history on (a route change, or connecting). */
  close (pop: unknown = true) {
    const opener = this.opener
    if (!opener) return
    this.unwatchLayout()
    if (this.pushedState) {
      this.pushedState = false
      window.removeEventListener('popstate', this.onPopState)
      if (pop !== false && history.state?.findPrinter) history.back()
    }
    this.search?.stop()
    ++this.chooserSession
    this.choosing = false
    this.stopAddressWatch?.()
    this.stopAddressWatch = null
    this.addressFlow?.abortController?.abort()
    ;(this.$refs.dialog as HTMLDialogElement | undefined)?.close()
    this.$emit('close')
    this.$nextTick(() => {
      if (!this.instanceDialogOpen && opener.isConnected) opener.focus({ preventScroll: true })
    })
  }

  onOutside (event: MouseEvent) {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) {
      this.close()
    }
  }

  trapTab (event: KeyboardEvent) {
    const dialog = this.$refs.dialog as HTMLDialogElement
    const targets = Array.from(dialog.querySelectorAll<HTMLElement>(
      'button:not([disabled]):not([tabindex="-1"]), input, a[href]'
    )).filter(node => node.offsetParent)
    const first = targets[0]
    const last = targets[targets.length - 1]
    if (event.shiftKey ? document.activeElement === first : document.activeElement === last) {
      event.preventDefault()
      ;(event.shiftKey ? last : first).focus()
    }
  }
}
</script>

<style scoped>
.fp {
  position: fixed;
  inset: 0;
  width: min(640px, calc(100% - 48px));
  max-width: none;
  max-height: min(760px, calc(100vh - 48px));
  margin: auto;
  padding: 24px 28px;
  border: 0;
  border-radius: var(--m3d-radius-lg);
  background: var(--m3d-surface);
  box-shadow: var(--m3d-glass-edge), var(--m3d-shadow-float);
  color: var(--m3d-text);
  font-family: var(--m3d-font-sans);
  font-variant-numeric: tabular-nums;
  overscroll-behavior: contain;
  overflow-y: auto;
  opacity: 0;
  transform: scale(0.96);
  --fp-motion: var(--m3d-motion-base);
  --fp-exit: calc(var(--fp-motion) * var(--m3d-motion-exit-ratio, 0.75));
  transition: opacity var(--fp-exit) var(--m3d-ease-exit),
    transform var(--fp-exit) var(--m3d-ease-exit),
    display var(--fp-exit) allow-discrete, overlay var(--fp-exit) allow-discrete;
}

.fp[open] {
  opacity: 1;
  transform: none;
  transition-duration: var(--fp-motion);
  transition-timing-function: var(--m3d-ease-enter);
}

.fp::backdrop {
  background: var(--m3d-overlay);
  opacity: 0;
  transition: opacity var(--m3d-motion-base) var(--m3d-ease-standard),
    display var(--m3d-motion-base) allow-discrete, overlay var(--m3d-motion-base) allow-discrete;
}

.fp[open]::backdrop { opacity: 0.5; }

@starting-style {
  .fp[open] { opacity: 0; transform: scale(0.96); }
  .fp[open]::backdrop { opacity: 0; }
}

.fp h2, .fp h3, .fp p { margin: 0; }

.fp h2 {
  padding-right: 36px;
  font-family: var(--m3d-font-title);
  font-size: 22px;
  font-weight: 700;
  letter-spacing: -0.01em;
}

.fp .fp__intro {
  margin-top: 6px;
  color: var(--m3d-text-muted);
  font-size: 14px;
  line-height: 20px;
}

.fp__back { display: none; }

.fp__close {
  position: absolute;
  top: 16px;
  right: 16px;
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: var(--m3d-radius-pill);
  background: var(--m3d-surface-2);
  color: var(--m3d-text-muted);
}

.fp__status {
  margin-top: 16px;
  padding: 14px 16px;
  border-radius: var(--m3d-radius-snackbar, calc((var(--m3d-radius-float) + var(--m3d-radius-md)) / 2));
  background: var(--m3d-surface-2);
}

.fp__row, .fp__actions, .fp__extra {
  display: flex;
  align-items: center;
  gap: 8px;
}

.fp__row { gap: 12px; }
.fp__result { min-height: 52px; }
.fp__result + .fp__result { border-top: 1px solid var(--m3d-border); }
.fp__actions, .fp__extra { flex-wrap: wrap; }
.fp__summary { flex: 1; min-width: 0; }
/* Frame 2.1e: the found printer is outlined in the accent. */
.fp__status--found { box-shadow: inset 0 0 0 1.5px var(--m3d-accent); }
.fp__status-title { font-size: 14px; font-weight: 600; }
.fp__name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.fp__detail {
  color: var(--m3d-text-muted);
  font-family: var(--m3d-font-mono);
  font-size: 12px;
}

.fp__reason {
  flex-basis: 100%;
  color: var(--m3d-text-muted);
  font-size: 12.5px;
  line-height: 18px;
}

.fp__link {
  margin-top: 4px;
  padding: 0;
  color: var(--m3d-text-muted);
  font-size: 13px;
  text-decoration: underline;
  text-underline-offset: 3px;
}

.fp__link:hover { color: var(--m3d-text); }
.fp__link:focus-visible { outline: 3px solid var(--m3d-focus-ring); outline-offset: 2px; }

.fp__error, .fp__address-error { color: var(--m3d-danger); }

.fp__radar {
  width: 32px;
  height: 32px;
  flex: none;
  color: var(--m3d-text-muted);
}

.fp__radar--scan {
  color: var(--m3d-accent);
  animation: fp-radar calc(var(--m3d-motion-instant) * 25) linear infinite;
}

@keyframes fp-radar { to { transform: rotate(1turn); } }

.fp__progress {
  margin-top: 6px;
  height: 3px;
  overflow: hidden;
  border-radius: var(--m3d-radius-pill);
  background: var(--m3d-fill);
}

.fp__progress::after {
  display: block;
  width: 40%;
  height: 100%;
  border-radius: inherit;
  background: var(--m3d-accent);
  content: '';
  animation: fp-progress calc(var(--m3d-motion-instant) * 25) var(--m3d-ease-standard) infinite alternate;
}

@keyframes fp-progress { to { transform: translateX(150%); } }

.fp__button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 32px;
  padding: 0 12px;
  border-radius: var(--m3d-radius-pill);
  background: var(--m3d-fill);
  color: var(--m3d-text);
  font-size: 13px;
  font-weight: 600;
}

.fp__button:hover, .fp__close:hover { background: var(--m3d-fill-strong); }

.fp__button--primary, .fp__button--primary:hover {
  background: var(--m3d-accent);
  color: var(--m3d-on-accent);
}

.fp__button[aria-disabled='true'], .fp__button:disabled { opacity: 0.65; }

.fp :is(a, button, input):focus-visible {
  outline: 3px solid var(--m3d-focus-ring);
  outline-offset: 2px;
}

.fp .fp__checks {
  display: grid;
  gap: 14px;
  margin: 18px 0 0;
  padding: 0;
  list-style: none;
  transition: opacity var(--m3d-motion-base) var(--m3d-ease-standard);
}

.fp__checks--found { opacity: 0.55; }

.fp__check { display: flex; gap: 12px; }
.fp__check-copy { min-width: 0; }

.fp__tile {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  flex: none;
  border-radius: var(--m3d-radius-sm);
  background: var(--m3d-surface-2);
  color: var(--m3d-accent);
}

.fp__tile .frame-icon { width: 18px; height: 18px; }

.fp h3 { font-size: 14px; font-weight: 600; }
.fp h3 span { color: var(--m3d-accent-text, var(--m3d-accent)); margin-right: 6px; font-size: 12px; }

.fp__check p, .fp footer {
  color: var(--m3d-text-muted);
  font-size: 13px;
  line-height: 19px;
}

.fp a:not(.fp__button) {
  display: inline-flex;
  align-items: center;
  min-height: 24px;
  color: var(--m3d-accent-text, var(--m3d-accent));
  font-size: 12.5px;
  font-weight: 600;
  text-decoration: underline;
  text-underline-offset: 3px;
}

.fp__extra, .fp__still { margin-top: 8px; }
.fp__still { --still-w: 88px; }

.fp__chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  padding: 0 9px;
  border-radius: var(--m3d-radius-pill);
  background: var(--m3d-fill);
  color: var(--m3d-text-muted);
  font-size: 12px;
  font-weight: 500;
}

.fp__chip .frame-icon { width: 12px; height: 12px; }
.fp__chip--ok { background: color-mix(in srgb, var(--m3d-success) 16%, transparent); }

.fp input {
  width: min(220px, 100%);
  height: 36px;
  padding: 0 10px;
  border-radius: var(--m3d-radius-sm);
  background: var(--m3d-fill);
  color: var(--m3d-text);
}

.fp__address-error { margin-top: 8px; font-size: 13px; overflow-wrap: anywhere; }
.fp footer { margin-top: 18px; }

@media (max-width: 599px) {
  /* On a phone Find printer is a full page, with Back to Printers, not a popup. */
  .fp {
    inset: var(--fp-top, 0px) 0 0;
    width: 100%;
    height: calc(100% - var(--fp-top, 0px));
    max-height: none;
    margin: 0;
    padding: 12px 16px 24px;
    border-radius: 0;
    background: var(--m3d-bg);
    box-shadow: none;
    transform: translateX(24px);
    --fp-motion: var(--m3d-motion-slow);
  }

  /* The MUON3D top bar stays above the page, so nothing is dimmed behind it. */
  .fp::backdrop { background: transparent; }

  /* The checks stack as their own rounded cards. */
  .fp .fp__checks { gap: 12px; margin-top: 16px; }

  .fp__check {
    padding: 14px;
    border-radius: var(--m3d-radius-float);
    background: var(--m3d-surface);
  }

  .fp__close { display: none; }

  .fp__back {
    display: flex;
    align-items: center;
    min-height: 44px;
    margin: 0 0 4px -8px;
    padding: 0 8px;
    color: var(--m3d-accent-text, var(--m3d-accent));
    font-size: 15px;
    font-weight: 500;
  }

  .fp__back span { margin-right: 4px; font-size: 22px; line-height: 1; }
  .fp__back:focus-visible { outline: 3px solid var(--m3d-focus-ring); outline-offset: 2px; }
  .fp h2 { padding-right: 0; }

  .fp__status { padding: 12px; }
  .fp__row:not(.fp__result) { flex-wrap: wrap; }
  .fp__actions { width: 100%; }

  @starting-style {
    .fp[open] { opacity: 0; transform: translateX(24px); }
  }
}

@media (prefers-reduced-motion: reduce) {
  .fp, .fp[open] { transform: none; }
  .fp__radar, .fp__progress::after { animation: none; }
  .fp .fp__checks { transition: none; }

  @starting-style { .fp[open] { transform: none; } }
}

</style>

<style>
html.m3d-reduced-motion dialog.fp,
html.m3d-reduced-motion dialog.fp[open] { transform: none; }

html.m3d-reduced-motion dialog.fp .fp__radar,
html.m3d-reduced-motion dialog.fp .fp__progress::after { animation: none; }

html.m3d-reduced-motion dialog.fp .fp__checks { transition: none; }

@starting-style {
  html.m3d-reduced-motion dialog.fp[open] { transform: none; }
}
</style>
