<template>
  <v-dialog
    ref="dialog"
    v-model="open"
    fullscreen
    persistent
    no-click-animation
    :transition="false"
    @keydown.esc="escape"
  >
    <div
      v-setup-page="open"
      class="ble-setup setup-shell"
      data-tid="ble-setup"
      role="dialog"
      aria-modal="true"
      aria-label="Set up over Bluetooth"
      @keydown.tab="cycle"
    >
      <setup-stop
        over-page
        :button="setUpAlready && stopConnected"
        :client="stopClient"
        :lan="lan"
        :printer-id="differed ? '' : printer.endpointId || ''"
        :active="open"
        :name="shortName"
      />
      <div
        v-if="phase === 'setup' && client"
        class="walk"
        data-tid="setup-ble-steps"
      >
        <p
          v-if="setUpAlready && !stopConnected"
          data-tid="ble-stop-by-hand"
        >
          {{ $t('app.muon.setup.moving.hand') }}
        </p>
        <setup-wifi-steps
          :client="client"
          over-bluetooth
          @close="open = false"
          @installing="installing = true"
          @pressed="finish"
        >
          <template #done-note>
            <div class="note">
              {{ word('bluetooth.done') }}
            </div>
          </template>
          <template #done>
            <button @click="finish">
              {{ word('bluetooth.back') }}
            </button>
          </template>
          <template #elsewhere>
            <button @click="finish">
              {{ word('bluetooth.back') }}
            </button>
          </template>
        </setup-wifi-steps>
      </div>
      <setup-gate-card
        v-else-if="phase === 'gate' && gate"
        :gate="gate"
        :name="shortName"
        :busy="asking"
        close-tid="ble-setup-close"
        data-tid="setup-ble-gate"
        @close="open = false"
        @again="compare"
      >
        <template #footer>
          <button
            data-tid="ble-gate-wifi"
            @click="useOtherWay"
          >
            {{ word('failed.use_wifi') }}
          </button>
        </template>
      </setup-gate-card>
      <setup-frame
        v-else
        ref="frame"
        :load-failed="phase === 'compare' && parts.failed"
        :view="page.view"
        :screen="page.title"
        :name="shortName"
        :step="phase === 'compare' || phase === 'mismatch' || phase === 'no-code' ? 1 : 0"
        :characters="phase === 'compare' && code || null"
        :waves="page.title === 'search.title'"
        :tid="'setup-ble-' + phase"
        close-tid="ble-setup-close"
        @close="open = false"
      >
        <template #title>
          <span
            :data-tid="phase === 'compare' && !code ? 'ble-sas-getting' : null"
            :role="page.error ? 'alert' : undefined"
          >
            {{ word(page.title) }}
          </span>
        </template>
        <template
          v-if="page.sub"
          #sub
        >
          {{ word(page.sub) }}
        </template>
        <template
          v-if="phase !== 'compare'"
          #body
        >
          <div
            v-if="phase === 'connecting'"
            class="note"
          >
            {{ printerName }}
          </div>
          <p
            v-if="setUpAlready && !stopConnected"
            data-tid="ble-stop-by-hand"
          >
            {{ $t('app.muon.setup.moving.hand') }}
          </p>
          <setup-own-wifi
            v-if="phase === 'hotspot'"
            :name="shortName"
            :hint="printer.localName"
            :characters-only="!link.compared"
          />
        </template>
        <template
          v-if="primary"
          #main
        >
          <button
            :key="primary.id"
            :data-tid="primary.id"
            :disabled="waitingForMatch"
            :aria-describedby="waitingForMatch ? 'ble-sas-hint' : undefined"
            @pointerdown="pressed = ready ? $event.currentTarget : null"
            @pointercancel="pressed = null"
            @click="primary.run($event)"
          >
            {{ word(primary.label) }}
          </button>
          <span
            v-if="waitingForMatch"
            id="ble-sas-hint"
            hidden
          >{{ word('compare.hint') }}</span>
        </template>
        <template
          v-if="secondary"
          #quiet
        >
          <button
            :data-tid="secondary.id"
            :class="{ 'setup-secondary': phase === 'compare' }"
            @click="secondary.run()"
          >
            {{ word(secondary.label) }}
          </button>
        </template>
        <template
          v-if="phase === 'compare' && code"
          #links
        >
          <span v-if="slow">{{ word('compare.dark_link') }}</span>
          <button
            data-tid="ble-sas-dark"
            @click="useOtherWay"
          >
            {{ word('compare.dark_q') }} {{ word('failed.use_wifi') }}
          </button>
        </template>
      </setup-frame>
    </div>
  </v-dialog>
</template>

<script lang="ts">
import { comparison } from '@/components/muon-setup/comparison'
import { Component, Prop, VModel, Vue, Watch } from 'vue-property-decorator'
import '@/components/muon-setup/stage-words'
import { DOUBLE_CLICK_MS } from '@/services/control/card-stop'
import { loadWalk, walk, walkReady } from '@/components/muon-setup/load-walk'
import { setupPage } from '@/components/muon-setup/setup-page'
import SetupFrame from '@/components/muon-setup/SetupFrame.vue'
import type { View } from '@/components/muon-setup/stage'
import SetupWifiSteps from '@/components/muon-setup/SetupWifiSteps.vue'
import SetupGateCard from '@/components/muon-setup/SetupGateCard.vue'
import SetupOwnWifi from '@/components/muon-setup/SetupOwnWifi.vue'
import SetupStop from '@/components/muon-setup/SetupStop.vue'
import { sameSuffix, suffixOf } from '@/services/muon-setup/route'
import { isPrinterPage } from '@/services/muon-setup/stop-key'
import { statedSuffix } from '@/services/muon-setup/waiting'
import { SetupVisit, mayBeMoving, normalPageFor, type SetupVisitIs } from '@/services/muon-setup/arrival'
import { connectForSetup, type BleSetupFailure, type BleSetupSession } from '@/services/muon-ble/setup'
import type { NearbyPrinter } from '@/services/muon-ble/nearby'
import { afterSetupRefusal } from '@/services/muon-ble/setupOffer'
import { createSetupClient, type SetupClient } from '@/services/muon-setup/client'
import { applyState, resetSetupState, setLocal, setupState, type SetupGate } from '@/services/muon-setup/state'
import { PENDING_TIMEOUT_MS, SETTLE_INTERVAL_MS, SETTLE_TIMEOUT_MS, type SetupState } from '@/services/muon-setup/types'

type Phase = 'connecting' | 'gate' | 'compare' | 'no-code' | 'mismatch' | 'failed' | 'hotspot' | 'setup' | 'lost'

/** The radio's own limits are shorter (link.ts); this one is for what comes after it, which has none. */
const CONNECT_LIMIT_MS = 75000
/** A wait this long gets a line on what to expect, or on what else to do. */
const SLOW_AFTER_MS = 15000

@Component<BluetoothSetupDialog>({
  provide () { return { comparison, setupWarning: this.warning } },
  directives: { setupPage },
  components: { SetupFrame, SetupGateCard, SetupOwnWifi, SetupStop, SetupWifiSteps }
})
export default class BluetoothSetupDialog extends Vue {
  @VModel({ type: Boolean })
    open!: boolean

  @Prop({ type: Object, required: true })
  readonly printer!: NearbyPrinter

  @Prop({ type: Boolean })
  readonly connectRequested!: boolean

  /** For tests: what `connectForSetup` is. */
  @Prop({ type: Function, default: connectForSetup })
  readonly connector!: typeof connectForSetup

  /** This printer's way on this network, where the page has proven one: the stop goes there too. */
  @Prop({ type: Object, default: null })
  readonly lan!: SetupClient | null

  /** The full id of the printer that was chosen, where one was: no other is set up here. */
  @Prop({ type: String, default: '' })
  readonly wanted!: string

  private isAnother (printerId: string): boolean {
    return !!this.wanted && printerId.toLowerCase() !== this.wanted.toLowerCase()
  }

  phase: Phase = 'connecting'
  /** An update was started over this link: the printer restarts and the link ends. */
  installing = false
  updateRestart = false
  failure: BleSetupFailure | null = null
  code = ''
  /** The printer has characters, they only did not come: the same way may be tried again. */
  canRetry = false
  /** The claim is on its way. */
  asking = false
  parts = walk
  /** This wait has gone on for a while. */
  slow = false
  private slowTimer: ReturnType<typeof setTimeout> | null = null
  private limitTimer: ReturnType<typeof setTimeout> | null = null
  client: SetupClient | null = null

  private visit = new SetupVisit()
  visitIs: SetupVisitIs = 'open'

  /**
   * The state held, where it is this printer's: every set-up of this tab shares it, and so does the printer Control has open.
   * One that gives no name counts once this window has read the printer itself.
   */
  get itsState (): SetupState | null {
    const stated = statedSuffix(setupState.state)
    const its = suffixOf(this.printer.localName) || suffixOf(this.printer.display)
    return (stated && its ? sameSuffix(stated, its) : this.reached) ? setupState.state : null
  }

  /** What of the printer's state the visit is judged by. */
  get visitFacts (): string {
    const state = this.itsState
    return `${state?.state} ${state?.needs_press} ${state?.driver?.client_id} ${setupState.local.changingWifi}`
  }

  @Watch('visitFacts')
  onVisitFacts () {
    this.visitIs = this.visit.see(this.itsState, setupState.local)
  }

  get setUpAlready (): boolean {
    return (this.phase === 'failed' && this.failure === 'set-up') || (this.phase === 'setup' && this.visitIs === 'set-up-already')
  }

  /** A connection to the printer is there now: this window's, or the page's on this network. */
  get stopConnected (): boolean {
    return !!this.lan || (this.phase === 'setup' && !!this.session)
  }

  /** Of the printer this window reached: nothing is carried over from one looked at before. */
  warning () {
    return this.moving
      ? {
          canOpen: this.answers && !!this.listPage,
          keyOpen: this.answers && !!this.stopClient && !this.overPrinterPage,
          open: this.openPrinterPage
        }
      : null
  }

  get moving (): boolean {
    if (this.setUpAlready || this.phase === 'mismatch' || !this.reached) return false
    return mayBeMoving(this.itsState)
  }

  /** The printer is heard over this window's connection just now. */
  get answers (): boolean {
    return ['compare', 'gate', 'no-code', 'setup'].includes(this.phase) && !!this.session && !setupState.unreachable
  }

  /** A printer's own page lies under this window: the stop key is that printer's, and is not named here. */
  get overPrinterPage (): boolean {
    return isPrinterPage(this.$route)
  }

  /** This window has read this printer's state. */
  reached = false

  /** The printer's normal page, where this browser already knows a way to it. Null over Bluetooth alone. */
  get listPage (): string | null {
    const name = this.printer.localName || this.printer.display
    return normalPageFor({ id: this.printer.endpointId ?? '', suffix: suffixOf(name), apiUrl: '' })
  }

  openPrinterPage () {
    const page = this.listPage
    if (!page) return
    this.open = false
    this.$router.push(page).catch(() => undefined)
  }

  /** What the stop is told: the last connection that was open. */
  stopClient: SetupClient | null = null
  /** The characters were not the same: that device and its id are gone for good. */
  differed = false
  /** This connection's: whether the person has compared its characters. */
  private link = { compared: false }
  private session: BleSetupSession | null = null
  /** Bumped by every attempt, so a late answer from an earlier one is dropped. */
  private attempt = 0
  /**
   * The undecided stretch's clock (KAN-1504), kept across redials so the cap counts from the
   * first undecided answer. Shared with `connectForSetup`, which fills it in while it waits.
   */
  settle: { from: number | null, pending: boolean } = { from: null, pending: false }
  private redialTimer: ReturnType<typeof setTimeout> | null = null
  /** Cancels a connect that is still waiting for the printer to decide. */
  private abort: AbortController | null = null

  get printerName (): string {
    return this.itsState?.printer?.display || this.printer.display || this.printer.localName || this.$t('app.muon.stage.printer').toString()
  }

  get shortName (): string {
    return this.itsState?.printer?.name || this.printerName.split(' · ')[0]
  }

  /** Why there are no characters: they did not come, or this printer has none here. */
  get noCode (): 'failed' | 'cannot' {
    return this.canRetry ? 'failed' : 'cannot'
  }

  get gate (): SetupGate | null {
    return setupState.gate
  }

  ready = false
  pressed: EventTarget | null = null

  get waitingForMatch () { return this.phase === 'compare' && !this.ready }

  private visibility?: IntersectionObserver

  comparisonRows () {
    return (this.$refs.frame as Vue | undefined)?.$el.querySelector('main .characters')
  }

  @Watch('code')
  async showCode (code: string) {
    this.visibility?.disconnect()
    this.ready = false
    this.pressed = null
    if (!code) return
    await this.$nextTick()
    const rows = this.comparisonRows()
    if (!rows || rows.querySelectorAll('span').length !== code.length) return
    // Focus can reach the spoken group before the visual animation finishes.
    const read = new Promise<void>(resolve => rows.addEventListener('focusin', () => resolve(), { once: true }))
    // Wait for the last glyph, including its stagger. Reduced motion has no animations.
    if (rows.getAnimations) {
      await Promise.allSettled(rows.getAnimations({ subtree: true }).map(animation => animation.finished))
    } else {
      const last = rows.querySelector('div:last-child span:last-child')!
      const style = getComputedStyle(last)
      if (style.animationName && style.animationName !== 'none') {
        await new Promise(resolve => last.addEventListener('animationend', resolve, { once: true }))
      }
    }
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    if (rows !== this.comparisonRows() || this.code !== code) return
    if (typeof IntersectionObserver !== 'undefined') {
      const unseen = new Set(Array.from(rows.children))
      const visible = new Promise<void>(resolve => {
        this.visibility = new IntersectionObserver(entries => {
          for (const entry of entries) if (entry.intersectionRatio === 1) unseen.delete(entry.target)
          if (!unseen.size) resolve()
        }, { threshold: 1 })
        unseen.forEach(row => this.visibility!.observe(row))
      })
      await Promise.race([read, visible])
      if (rows !== this.comparisonRows()) return
      this.visibility?.disconnect()
    }
    await new Promise(resolve => setTimeout(resolve, DOUBLE_CLICK_MS))
    if (rows === this.comparisonRows() && this.code === code) this.ready = true
  }

  word (key: string): string {
    return this.$t('app.muon.stage.' + key, { name: this.shortName, ssid: key === 'bluetooth.joined' ? this.joinedWifi : '' }).toString()
  }

  get page (): { view: View, title: string, sub?: string, error?: boolean } {
    switch (this.phase) {
      case 'compare':
        if (!this.code) return { view: 'found', title: 'compare.getting', sub: this.slow ? 'compare.connecting_slow' : undefined }
        return { view: 'code', title: 'compare.title', sub: 'compare.sub' }
      case 'mismatch': return { view: 'found', title: 'mismatch.title', sub: 'mismatch.sub', error: true }
      case 'hotspot': return { view: 'hot', title: 'own_wifi.title' }
      case 'no-code': return { view: 'none', title: `compare.${this.noCode}_title`, sub: `compare.${this.noCode}_body`, error: true }
      case 'failed': {
        const reason = 'failed.' + (this.failure || 'unreachable').replace('-', '_')
        return { view: 'none', title: reason + '_title', sub: reason, error: true }
      }
      case 'lost':
        return this.updateRestart
          ? { view: 'join', title: 'bluetooth.restarting', sub: 'bluetooth.restart' }
          : { view: 'join', title: 'failed.dropped_title', sub: this.joinedWifi ? 'bluetooth.joined' : 'bluetooth.lost', error: true }
      default: return {
        view: 'search',
        title: this.settle.pending ? 'connecting.preparing' : 'search.title',
        sub: this.slow ? 'compare.connecting_slow' : 'search.sub'
      }
    }
  }

  get primary () {
    switch (this.phase) {
      case 'compare':
        if (!this.code) return null
        return { id: 'ble-sas-match', label: 'compare.yes', run: this.match }
      case 'mismatch': return { id: 'ble-retry', label: 'mismatch.again', run: this.connect }
      case 'no-code': return { id: 'ble-code-wifi', label: 'failed.use_wifi', run: this.useOtherWay }
      case 'failed':
        if (this.failure === 'set-up') return this.printer.endpointId ? { id: 'ble-pair-instead', label: 'failed.pair', run: this.pairInstead } : null
        if (this.failure === 'unsupported') return this.wifi
        return { id: 'ble-retry', label: 'failed.retry', run: this.connect }
      case 'lost': return this.joinedWifi || this.updateRestart ? null : { id: 'ble-retry', label: 'failed.retry', run: this.connect }
      default: return null
    }
  }

  get wifi () {
    return { id: 'ble-use-wifi', label: 'failed.use_wifi', run: () => { this.phase = 'hotspot' } }
  }

  get secondary () {
    switch (this.phase) {
      case 'connecting': return { id: 'ble-use-other', label: 'failed.use_wifi', run: this.useOtherWay }
      case 'compare':
        if (!this.code) return null
        return { id: 'ble-sas-mismatch', label: 'compare.no', run: this.theyDiffer }
      case 'no-code': return this.canRetry ? { id: 'ble-code-again', label: 'failed.retry', run: this.connect } : null
      case 'mismatch': return { id: 'ble-use-wifi', label: 'failed.use_wifi', run: this.useOtherWay }
      case 'failed': return this.failure === 'set-up' || this.failure === 'unsupported' ? null : this.wifi
      case 'lost': return { id: 'ble-back', label: 'bluetooth.back', run: this.finish }
      default: return null
    }
  }

  escape () {
    if (this.phase === 'connecting' || this.phase === 'setup') return
    const dialog = this.$refs.dialog as Vue & { getOpenDependents: () => Vue[] }
    if (!dialog.getOpenDependents().length) this.open = false
  }

  cycle (event: KeyboardEvent) {
    const controls = Array.from((event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('button:enabled, a[href], input:enabled, select:enabled, [tabindex="0"]'))
      .filter(el => el.offsetWidth && el.tabIndex >= 0)
    const first = controls[0]
    const last = controls[controls.length - 1]
    if (!first || event.target !== (event.shiftKey ? first : last)) return
    event.preventDefault()
    ;(event.shiftKey ? last : first).focus()
  }

  get joinedWifi (): string | null {
    const network = setupState.state?.steps.network
    return network && network.addresses.length ? network.ssid ?? this.$t('app.muon.stage.bluetooth.network').toString() : null
  }

  created () {
    this.connect()
  }

  destroyed () {
    this.visibility?.disconnect()
    this.hangUp()
  }

  /** The start of a wait, or its end. */
  private waits (on: boolean) {
    if (this.slowTimer !== null) clearTimeout(this.slowTimer)
    this.slowTimer = on ? setTimeout(() => { this.slow = true }, SLOW_AFTER_MS) : null
    this.slow = false
  }

  /** The printer has answered, or this page has given up on it. */
  private connected () {
    if (this.limitTimer !== null) clearTimeout(this.limitTimer)
    this.limitTimer = null
  }

  /** The yes at the printer came, or the other device let go: on with the characters. */
  @Watch('gate')
  onGate (gate: SetupGate | null) {
    if (!gate && this.phase === 'gate' && !this.asking) this.compare()
  }

  get printerCode () { return setupState.state?.nearby?.code } @Watch('printerCode') onPrinterCode (now?: string) { if (!now && this.phase === 'compare' && this.code.length === 8 && !this.asking) this.compare() }

  @Watch('open')
  async onOpen (value: boolean) {
    if (value) return
    // Closed before anything was set: the printer is as new as it was, and free for the next device.
    if (setupState.state?.state === 'new') await this.client?.release()
    await this.hangUp()
  }

  /** `redial` carries the undecided clock on; a person's own try starts it again. */
  async connect (redial: boolean | Event = false) {
    if (redial !== true) this.settle = { from: null, pending: false }
    await this.hangUp()
    const attempt = ++this.attempt
    this.installing = false
    this.updateRestart = false
    this.phase = 'connecting'
    this.failure = null
    this.waits(true)
    const expected = this.printer.endpointId
    const abort = new AbortController()
    this.abort = abort
    const link = this.link = { compared: false }
    // A printer that says it is still preparing is waited for longer (`settle`); one that says nothing at all is not.
    const limit = () => {
      if (attempt !== this.attempt) return
      if (this.settle.pending || this.settle.from !== null) { this.limitTimer = setTimeout(limit, CONNECT_LIMIT_MS); return }
      this.hangUp()
      this.failure = 'not-ready'
      this.phase = 'failed'
    }
    this.limitTimer = setTimeout(limit, CONNECT_LIMIT_MS)
    const result = await this.connector(this.printer, {
      signal: abort.signal,
      settle: this.settle,
      // The stop has this connection from the moment it is open, also while the printer is still preparing.
      onTransport: (transport, printerId, hangUp) => {
        if (attempt === this.attempt && !this.isAnother(printerId)) this.stopClient = createSetupClient({ transport, printerId, overBluetooth: true, compared: () => link.compared, hangUp })
      }
    })
    if (attempt !== this.attempt) {
      if (result.ok) result.session.close()
      return
    }
    this.connected()
    if (!result.ok) {
      // The stop's connection goes with the one that failed: nothing is called sent over it.
      this.stopClient?.stop()
      // A late advertisement can arrive during the setup probe. Preserve the
      // chooser's Connect intent only while the selected identity still matches.
      const samePrinter = expected && expected === this.printer.endpointId
      if (samePrinter && result.reason === 'set-up' &&
        (this.connectRequested || afterSetupRefusal(this.printer, result.reason) === 'pair')) return this.pairInstead()
      this.failure = result.reason
      this.phase = 'failed'
      return
    }
    const session = result.session
    // Nothing is read from it, claimed or sent: not even a stop.
    if (this.isAnother(session.printerId)) {
      session.close()
      this.open = false
      this.$emit('another')
      return
    }
    this.session = session
    this.code = ''
    resetSetupState()
    setLocal({ droveSetup: false, changingWifi: false, joinRev: null })
    this.visit = new SetupVisit()
    applyState(session.state, { fromGet: true })
    this.reached = true
    if (setupState.undecidedSince === null) {
      this.settle = { from: null, pending: false }
    } else {
      // Kept from the first undecided answer: a redial never restarts the cap.
      this.settle.from ??= Date.now()
      if (setupState.pendingSince !== null) this.settle.pending = true
    }
    const client = createSetupClient({ transport: session.transport, printerId: session.printerId, overBluetooth: true, compared: () => link.compared, hangUp: () => { session.close().catch(() => {}) } })
    this.client = client
    this.stopClient = client
    // Reads only, every 2 s: they carry the code to the printer's screen.
    client.start(walkReady)
    session.closed.then(() => this.onDropped(attempt))
    if (session.state.capabilities?.compare_required) return this.compare()
    // A printer from before that shows the six characters of the connection itself.
    this.waits(true)
    this.code = session.code
    this.phase = 'compare'
  }

  /** Claims the set-up, which the printer wants first, and gets the characters its screen then shows. */
  async compare () {
    const { client, session, attempt } = this
    if (!client || !session || this.asking) return
    this.asking = true
    this.code = ''
    if (this.phase !== 'gate') this.phase = 'compare'
    this.waits(true)
    try {
      await loadWalk()
      if (!walkReady() || attempt !== this.attempt || session !== this.session || !this.open) return
      const claimed = await client.claimDriver().catch(() => null)
      if (attempt !== this.attempt) return
      if (!claimed?.ok) {
        this.canRetry = true
        this.phase = setupState.gate ? 'gate' : 'no-code'
        return
      }
      this.phase = 'compare'
      const compared = await client.compare({ printer: session.printerId, page: session.pageId })
      if (attempt !== this.attempt) return
      if (compared.ok) {
        this.code = compared.code
        this.waits(true)
      } else if (compared.reason === 'changed') {
        await this.theyDiffer()
      } else {
        this.canRetry = compared.reason !== 'unavailable'
        this.phase = setupState.gate ? 'gate' : 'no-code'
      }
    } finally {
      if (attempt === this.attempt) this.asking = false
    }
  }

  /**
   * The printer's own Wi-Fi, which needs nothing from its screen. This page lets go of the set-up first: nothing was set, so
   * whichever device goes on there is not asked about.
   */
  async useOtherWay () {
    const client = this.client
    this.phase = 'hotspot'
    await client?.release()
    await this.hangUp()
  }

  match (event: MouseEvent) {
    const pressed = this.pressed
    this.pressed = null
    if (!this.ready || !this.code || this.phase !== 'compare') return
    if (event.currentTarget !== (event.detail ? pressed : document.activeElement)) return
    this.theyMatch()
  }

  theyMatch () {
    this.link.compared = true
    this.client?.keepToken()
    this.client?.post('driver/live', { live: { step: setupState.state?.cursor } }, { rev: false }).catch(() => null)
    this.waits(false)
    this.phase = 'setup'
  }

  async theyDiffer () {
    // Forgotten at once: nothing goes to that device any more, not even a stop.
    this.differed = true
    this.client?.forgetToken()
    this.stopClient?.stop()
    this.stopClient = null
    this.client?.stop()
    this.client = null
    this.$emit('differed', this.printer)
    await this.hangUp()
    this.phase = 'mismatch'
  }

  /** muon-link hangs a setup session up when setup completes, or the radio went. */
  onDropped (attempt: number) {
    if (attempt !== this.attempt || !this.session) return
    this.client?.stop()
    this.session = null
    if (!['gate', 'compare', 'setup'].includes(this.phase)) return
    // An install restarts the printer, so its link going is expected, not a fault.
    this.updateRestart = this.installing || setupState.state?.op?.kind === 'update_install'
    if (setupState.state?.state === 'complete') {
      this.phase = 'setup'
      return
    }
    // `pending` or `unknown` is not "lost": the printer has not decided yet.
    // Dial again every SETTLE_INTERVAL_MS, and after 30 s (12 min for pending) take the
    // ordinary "couldn't reach" path.
    if (setupState.undecidedSince !== null) {
      this.settle.from ??= Date.now()
      if (setupState.pendingSince !== null) this.settle.pending = true
      const cap = this.settle.pending ? PENDING_TIMEOUT_MS : SETTLE_TIMEOUT_MS
      if (Date.now() - this.settle.from < cap) {
        this.redialTimer = setTimeout(() => { this.redialTimer = null; this.connect(true) }, SETTLE_INTERVAL_MS)
        return
      }
      this.failure = 'not-ready'
      this.phase = 'failed'
      return
    }
    this.phase = 'lost'
  }

  async hangUp () {
    this.attempt++
    this.asking = false
    this.connected()
    this.waits(false)
    this.abort?.abort()
    this.abort = null
    if (this.redialTimer !== null) clearTimeout(this.redialTimer)
    this.redialTimer = null
    this.client?.stop()
    this.stopClient?.stop()
    const session = this.session
    this.session = null
    await session?.close().catch(() => {})
  }

  finish () {
    this.open = false
    this.$emit('finished')
  }

  /** Hangs up this setup attempt, then hands the printer to the pairing way in. */
  async pairInstead () {
    await this.hangUp()
    this.open = false
    this.$emit('pair', this.printer)
  }
}
</script>

<style scoped>
.ble-setup {
  position: fixed;
  overflow: auto;
  color: var(--m3d-text);
  overflow-wrap: anywhere;
}
.walk { display: flex; flex-direction: column; color: #f4f6f6; flex: 1 0 0; min-height: 0; }
.setup-stop { box-sizing: border-box; width: min(100%, 680px); margin: 0 auto; padding: 16px; }
.setup-stop { position: relative; display: flex; z-index: 2; background: var(--m3d-surface); }
</style>
