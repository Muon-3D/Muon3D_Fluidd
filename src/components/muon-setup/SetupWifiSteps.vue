<template>
  <div class="muon-setup-steps">
    <div
      v-if="addressAdvice"
      role="alert"
    >
      {{ addressAdvice }}
      <a
        v-if="onHotspot"
        href="http://10.42.0.1/setup"
      >{{ $t('app.muon.setup.start.open') }}</a>
    </div>
    <setup-frame
      v-if="!later && (needsWalk || parts.failed)"
      view="search"
      :load-failed="parts.failed"
      :closable="!pressStart"
      :close-tid="closeTid"
      @close="$emit('close')"
    >
      <template #title>
        {{ word('connecting.title') }}
      </template>
    </setup-frame>
    <setup-gate-card
      v-else-if="screen === 'S9w' && gate"
      :gate="gate"
      :close-tid="closeTid"
      :closable="!pressStart"
      :body="pressStart && gate.kind === 'held' ? freeWords : ''"
      :name="name"
      :busy="busy"
      @close="$emit('close')"
      @again="start()"
    />
    <component
      :is="later.SetupPressCard"
      v-else-if="later && screen === 'S8p'"
      :name="name"
      :closable="!pressStart"
      :close-tid="closeTid"
      :watched="!overBluetooth"
      @close="$emit('close')"
      @pressed="$emit('pressed')"
    />
    <component
      :is="later.SetupWalk"
      v-else-if="later && needsWalk"
      :steps="controller"
      @close="$emit('close')"
    >
      <template #done>
        <slot name="done" />
      </template>
      <template #done-note>
        <slot name="done-note" />
      </template>
    </component>
    <setup-frame
      v-else
      :tid="page.tid"
      :line="page.view === 'joined' ? 1 : null"
      :step="page.step"
      :display="page.screen === 'online' ? 'idle' : undefined"
      :position="position"
      :view="reconnecting || lostFor >= 5 ? 'join' : page.view"
      :screen="page.screen"
      :name="name"
      :ssid="joiningSsid"
      :closable="!pressStart"
      :close-tid="closeTid"
      :suspended="!!plainAsk"
      :unreachable="unreachableMessage"
      @close="$emit('close')"
    >
      <template #title>
        {{ page.title }}
      </template>
      <template
        v-if="page.sub"
        #sub
      >
        {{ page.sub }}
      </template>
      <template #body>
        <div
          v-if="writeError && screen !== 'S7f'"
          role="alert"
          data-tid="write-error"
        >
          {{ writeError }}
        </div>
        <template v-if="unavailable">
          <a
            :href="printerPageUrl"
            data-tid="setup-unavailable-open"
          >{{ word('unavailable.open') }}</a>
        </template>
        <div
          v-else-if="screen === 'S1' && overBluetooth"
          class="note"
        >
          {{ word('extra.bluetooth') }}
        </div>
        <template v-else-if="screen === 'S9'">
          <div
            v-if="elsewhere"
            class="note"
          >
            {{ freeWords }}
          </div>
          <div
            v-else-if="network.addresses.length"
            class="note"
          >
            {{ word('joined.sub', { ssid: network.ssid || word('extra.network') }) }}
          </div>
          <slot
            v-if="!elsewhere || overBluetooth"
            name="elsewhere"
          />
        </template>
      </template>
      <template #main>
        <button
          v-if="unavailable"
          data-tid="setup-unavailable-again"
          @click="client.get()"
        >
          {{ word('gate.again') }}
        </button>
        <button
          v-else-if="screen === 'S0' && waitedLong"
          data-tid="setup-connecting-again"
          @click="client.get()"
        >
          {{ word('gate.again') }}
        </button>
        <button
          v-else-if="screen === 'S1'"
          :disabled="busy"
          data-tid="setup-start"
          @click="start()"
        >
          <template v-if="busy && !later">
            Loading…
          </template>
          <template v-else>
            {{ page.screen === 'online' ? word('not_set_up.finish') : $t('app.muon.new_printer.start') }}
          </template>
        </button>
      </template>
      <template #quiet>
        <slot
          v-if="screen === 'S1'"
          name="start"
        />
      </template>
    </setup-frame>
  </div>
</template>

<script lang="ts">
import { watchKeyField } from '@/components/widgets/wifi/keyField'
import { Component, Prop, Vue, Watch } from 'vue-property-decorator'
import { GATEWAY_STATUSES, POLL_INTERVAL_MS, SetupHttpError, type PostOptions, type SetupClient } from '@/services/muon-setup/client'
import { isOwnHotspot } from '@/services/muon-cloud/private-address'
import { setupAddressMessage } from '@/services/muon-setup/refused'
import { pageLanguageFor } from '@/services/muon-setup/language'
import { holdsSetup, screenFor, type ScreenId } from '@/services/muon-setup/screen'
import { frameSteps, previousStep } from '@/services/muon-setup/steps'
import { setLocal, setupState, type SetupGate } from '@/services/muon-setup/state'
import type { SetupNetwork, SetupResult, SetupState, StepId } from '@/services/muon-setup/types'
import { validPsk, writeErrorCopy } from '@/services/muon-setup/wifiCopy'
import { browserForbidsPlain, unconfirmedText, type EncryptedWay } from '@/services/wifi/plain-send'
import SetupFrame from './SetupFrame.vue'
import type { View } from './stage'
import SetupGateCard from './SetupGateCard.vue'
import { loadWalk, walk } from './load-walk'

export type PrinterCheck = 'match' | 'mismatch' | 'unknown'

type RemoteMode = 'local' | 'cloud' | 'later'

/** The printer has been silent this long: the Connecting card adds what to check. */
const CONNECTING_HINT_AFTER_MS = 15000

/**
 * First-run setup's steps (05-phone-setup-page.md §3), in the shared
 * frame, for any page with a `SetupClient`: `/setup` on the printer's
 * hotspot, and Control setting a printer up over Bluetooth. Which screen
 * shows is `screenFor`'s answer alone; this component keeps no step order.
 * Steps that need someone at the printer (the first calibration, other
 * network and enterprise Wi-Fi) stay on its screen. Every wait here ends: by
 * itself, or with what to do next.
 */
@Component<SetupWifiSteps>({
  components: { SetupFrame, SetupGateCard },
  provide () { return this.saysReconnecting ? { setupConnection: this.connection } : {} }
})
export default class SetupWifiSteps extends Vue {
  @Prop({ type: Object, required: true })
  readonly client!: SetupClient

  get controller () { return this }
  parts = walk
  entry: View | null = null

  get later () { return this.parts.loaded }
  get needsWalk () { return !this.unavailable && !['S0', 'S1', 'S9'].includes(this.screen) }

  get closeTid () { return this.overBluetooth ? 'ble-setup-close' : undefined }
  get applying () { return this.state?.op?.kind === 'region_apply' }
  get elsewhere () { return this.state?.driver && this.state.driver.kind !== 'panel' }

  word (key: string, values: Record<string, unknown> = {}): string {
    return this.$t('app.muon.stage.' + key, { name: this.name, ...values }).toString()
  }

  // The printer still decides which step is current. Different prompts can
  // share a camera view, but each has its own heading and focus.
  get page () {
    const show = (screen: string, view: View, step: number, title: string, sub = '', tid?: string) =>
      ({ screen, view, step, title, sub, tid })
    if (this.unavailable) return show('unsupported', 'none', 0, this.word('unavailable.title'), this.word('unavailable.body'), 'setup-unavailable')
    switch (this.screen) {
      case 'S0': return show('connecting', 'search', 0, this.word('connecting.title'), this.waitedLong ? this.waitedHint : '', 'setup-connecting')
      case 'S1': return this.network.addresses.length && this.cursor === 'name'
        ? show('online', 'joined', 3, this.word('not_set_up.title'), this.word('not_set_up.sub'))
        : show('start', 'find', this.overBluetooth ? 2 : 0, this.word('start.title'), this.display)
      default: return this.elsewhere
        ? show('elsewhere', 'region', 2, this.word('elsewhere.title'), this.word('elsewhere.body', { device: this.deviceName }), 'setup-elsewhere')
        : show('panel', 'region', 2, this.word('at_printer.title'), this.word('at_printer.body'))
    }
  }

  @Prop({ type: Boolean, default: false })
  readonly overBluetooth!: boolean

  /**
   * The person already pressed Start on the page around this one (the new-printer
   * start page): press this step's Start for them, once, when it first shows.
   */
  @Prop({ type: Boolean, default: false })
  readonly autoStart!: boolean

  /** The page around this one does not go on by itself once the printer is free: its words ask for Start. */
  @Prop({ type: Boolean, default: false })
  readonly pressStart!: boolean

  /** The page around this one has no line of its own for a printer that is away for a moment. */
  @Prop({ type: Boolean, default: false })
  readonly saysReconnecting!: boolean

  @Prop(Boolean) readonly reconnecting!: boolean

  /** Encrypted ways to this printer that are there now, offered before a plain send (KAN-12698). */
  @Prop({ type: Array, default: () => [] })
  readonly encryptedWays!: EncryptedWay[]

  /** Asked before a plain send, and again right before it. Without one the page's own printer is meant. */
  @Prop({ type: Function, default: null })
  readonly checkPrinter!: (() => Promise<PrinterCheck>) | null

  /** A join waiting for "send without encryption?". Dropped with the answer: the yes is never kept. */
  plainAsk: { network: SetupNetwork, blocked: boolean, unconfirmed: boolean } | null = null
  checking = false

  private autoStarted = false
  private gone = false
  private cancelAutoWait: (() => void) | null = null
  private hintTimer: ReturnType<typeof setTimeout> | null = null
  /** The printer has stayed silent for a while: say what to check. */
  waitedLong = false

  get unavailable (): boolean {
    return setupState.unavailable && !this.state
  }

  get waitedHint (): string {
    return this.state?.hotspot?.ssid ? this.word('connecting.stay_on_wifi', { ssid: this.hotspotSsid }) : this.word('same_network')
  }

  /** The printer's own page: a plain link that loads Control fresh, as /setup's "Open" does. */
  get printerPageUrl (): string {
    return new URL(import.meta.env.BASE_URL || '/', window.location.href).href
  }

  networks: SetupNetwork[] = []
  cable: string | null = null
  scanning = false
  scanError: string | null = null
  selected: string | null = null
  password = ''
  private lastPrinter = ''
  private scanId = 0
  private generation = 0
  showPassword = false
  passwordError: string | null = null
  busy = false
  writeError: string | null = null
  addressAdvice: string | null = null

  get onHotspot () {
    return isOwnHotspot(location.hostname)
  }

  private refused (error: unknown, claim = false) {
    const message = String((error as Error)?.message ?? error)
    this.addressAdvice = error instanceof SetupHttpError && error.wrongAddress ? message : setupAddressMessage(message)
    if (this.addressAdvice) return
    this.writeError = claim || !(error instanceof SetupHttpError)
      ? message
      : GATEWAY_STATUSES.includes(error.status) ? this.cannotReach : this.word('extra.refused', { message })
  }

  private refusedResult (result: SetupResult) {
    this.addressAdvice = setupAddressMessage(result.error?.message)
    if (!this.addressAdvice) this.writeError = writeErrorCopy(result.error, this.name)
  }

  confirmSkip = false
  languages: string[] = []
  nameDraft = ''
  readyManifest: Array<Record<string, unknown>> = []
  regionOptions: { countries: string[], preselect: string | null } | null = null
  regionPicked: string | null = null
  finishFailed = false
  now = Date.now()
  /** When the screen that shows came up. */
  since = Date.now()
  private ticker: ReturnType<typeof setInterval> | null = null
  remoteChoice: RemoteMode | null = null

  get state (): SetupState | null {
    return setupState.state
  }

  get screen (): ScreenId {
    return screenFor(setupState.state, setupState.local, setupState.gate)
  }

  get gate (): SetupGate | null {
    return setupState.gate
  }

  /** When a printer another device holds is free again, and what to do then. */
  get freeWords (): string {
    if (!this.pressStart) return this.word('elsewhere.free')
    // Once something was set, the printer asks about the next device at its own screen.
    const key = this.state?.state === 'new' ? 'app.muon.setup.elsewhere.start' : 'app.muon.setup.elsewhere.start_yes'
    return this.$t(key).toString()
  }

  /** Seconds since the printer was last heard, where the page around this one does not say so itself. */
  get lostFor (): number {
    const since = setupState.disconnectedSince
    return this.saysReconnecting && this.state && since !== null ? Math.max(0, (this.now - since) / 1000) : 0
  }

  connection () {
    if (this.lostFor < 5) return ''
    const title = this.word('reconnecting.title')
    return this.lostFor < 15 ? title : title + '. ' + this.word('reconnecting.check_screen', { ssid: this.hotspotSsid })
  }

  get hotspotSsid (): string {
    return this.state?.hotspot?.ssid ?? 'Muon-…'
  }

  get deviceName (): string {
    const known = ['iphone', 'ipad', 'android', 'mac', 'windows', 'linux']
    const device = this.state?.driver?.device ?? ''
    const word = known.includes(device) ? device : 'other'
    return this.$t(`app.muon.setup.device.${word}`).toString()
  }

  get name (): string {
    return this.state?.printer.name ?? this.$t('app.muon.stage.printer').toString()
  }

  get display (): string {
    return this.state?.printer.display ?? this.name
  }

  get network (): SetupState['steps']['network'] {
    return this.state?.steps.network ?? {
      status: 'pending',
      kind: null,
      ssid: null,
      addresses: [],
      hostname_local: null,
      internet: null,
      error: null,
      region_confirmed: false,
      region_error: null
    }
  }

  get cursor () {
    return this.state?.cursor ?? null
  }

  get position (): string {
    const steps = frameSteps(this.state, this.screen)
    const at = steps.findIndex(step => step.status === 'on')
    if (at < 0) return ''
    return this.word(this.state?.state === 'complete' ? 'extra.total' : 'extra.step', { n: at + 1, total: steps.length })
  }

  /** Where Back goes: the printer's `goto` only takes an earlier done or skipped step. */
  get previous (): StepId | null {
    return previousStep(this.state)
  }

  get selectedNetwork (): SetupNetwork | null {
    return this.networks.find(n => n.ssid === this.selected) ?? null
  }

  /** Linking needs the internet and a synced clock (02 §5.9); say so rather than offer it. */
  get cloudBlocked (): string | null {
    if (!this.state) return null
    if (this.state.capabilities.cloud_link === false) return this.word('extra.no_cloud')
    if (this.network.internet !== true) return this.word('extra.offline')
    if (this.state.clock.synced !== true) return this.word('extra.clock')
    return null
  }

  get joiningSsid (): string {
    return this.state?.op?.target ?? this.selected ?? this.network.ssid ?? this.word('extra.network')
  }

  get regionCountry (): string | null {
    return this.regionPicked ?? this.state?.region?.detected_country ?? this.regionOptions?.preselect ?? null
  }

  @Watch('cursor', { immediate: true })
  onCursor (cursor: string | null) {
    if (cursor === 'name') this.nameDraft = this.state?.steps.name.value || this.state?.steps.name.derived || ''
    if (cursor === 'remote') this.remoteChoice = this.cloudBlocked ? 'local' : 'cloud'
    this.addressAdvice = null
    this.writeError = null
  }

  /** The internet or clock went while "Link to my account" was picked: fall back to the choice that works. */
  @Watch('cloudBlocked')
  onCloudBlocked (blocked: string | null) {
    if (blocked && this.remoteChoice === 'cloud') this.remoteChoice = 'local'
  }

  @Watch('screen', { immediate: true })
  onScreen (screen: ScreenId, previous?: ScreenId) {
    // The view after Start gets its own frame. Carry the camera across that boundary.
    this.entry = previous === 'S1'
      ? this.network.addresses.length && this.cursor === 'name' ? 'joined' : 'find'
      : !previous && this.overBluetooth && screen === 'S3' ? 'code' : null
    if (this.claimAgain !== null) {
      clearTimeout(this.claimAgain)
      this.claimAgain = null
    }
    this.since = this.now = Date.now()
    if (screen === 'S0') this.showPassword = false
    else if (screen !== 'S3') this.clearPassword()
    this.maybeAutoStart()
  }

  /** A write that got no answer, and the state that came next shows that it did not arrive. */
  @Watch('writeLost')
  onWriteLost (lost: boolean) {
    if (!lost) return
    this.writeError = this.$t('app.muon.setup.start.lost', { name: this.name }).toString()
    setLocal({ joinRev: null })
    setupState.lostWrite = null
  }

  get writeLost (): boolean {
    return setupState.lostWrite?.failed === true
  }

  /** The page around this one may say "start" only once it knows this is the right printer. */
  @Watch('autoStart')
  onAutoStart (on: boolean) {
    if (on) this.maybeAutoStart()
    else this.cancelAutoWait?.()
  }

  maybeAutoStart () {
    if (this.screen === 'S1' && this.autoStart && !this.autoStarted) {
      this.autoStarted = true
      this.startWhenReady()
    }
  }

  beforeDestroy () {
    this.gone = true
    if (this.claimAgain !== null) clearTimeout(this.claimAgain)
    this.cancelAutoWait?.()
    if (this.hintTimer !== null) clearTimeout(this.hintTimer)
    if (this.ticker !== null) clearInterval(this.ticker)
  }

  private optionsLoaded: Promise<unknown> = Promise.resolve()

  created () {
    loadWalk()
    watchKeyField(this, () => { if (document.hidden) this.showPassword = false }, this.clearPassword)
    this.$watch(() => setupState.disconnectedSince, () => { this.showPassword = false })
    this.hintTimer = setTimeout(() => { this.waitedLong = true }, CONNECTING_HINT_AFTER_MS)
    this.ticker = setInterval(() => { this.now = Date.now() }, 1000)
    this.optionsLoaded = Promise.resolve(this.client.options())
      .then(o => {
        this.languages = (o.languages ?? []).map(l => l.code)
        this.readyManifest = o.ready_manifest?.items ?? []
        this.regionOptions = o.region ?? null
      })
      .catch(() => {})
  }

  /** Start for the person: after the language list has loaded, but never waiting on it for long. */
  async startWhenReady () {
    this.busy = true
    // The immediate `screen` watcher runs before created(): let it set `optionsLoaded` first.
    await Promise.resolve()
    let timer: ReturnType<typeof setTimeout> | null = null
    await Promise.race([
      this.optionsLoaded,
      new Promise<void>(resolve => {
        timer = setTimeout(resolve, 2000)
        this.cancelAutoWait = () => { if (timer !== null) clearTimeout(timer); resolve() }
      })
    ])
    if (timer !== null) clearTimeout(timer)
    this.cancelAutoWait = null
    this.busy = false
    // Gone, or the page around this one took its "start" back (a mismatch): claim nothing.
    if (this.gone || !this.autoStart) {
      this.autoStarted = false
      return
    }
    await this.start(true)
  }

  needsPassword (n: SetupNetwork): boolean {
    return !['open', 'owe'].includes(n.security)
  }

  // Keep the selection through a gap only when the same printer answers again.
  @Watch('state.printer.fingerprint', { immediate: true })
  onPrinter (printer?: string) {
    if (!this.state || (printer && printer === this.lastPrinter)) return
    this.lastPrinter = printer ?? ''
    this.networks = []
    this.cable = null
    this.selected = null
    this.clearPassword()
  }

  get canFinish () { return this.screen === 'S7f' && !!this.later }

  @Watch('canFinish', { immediate: true })
  onCanFinish (ready: boolean) {
    if (ready) this.finish()
  }

  get wifiPrinter (): string | null {
    return this.later && this.screen === 'S3' ? this.lastPrinter : null
  }

  @Watch('wifiPrinter', { immediate: true })
  onWifiPrinter (printer: string | null) {
    if (printer === null) this.scanId++
    else this.scan(true)
  }

  async scan (rescan: boolean) {
    const id = ++this.scanId
    this.scanning = true
    this.scanError = null
    const result = await this.client.networks(rescan).catch(() => null)
    if (id !== this.scanId) return
    this.scanning = false
    if (!result) this.scanError = this.word('extra.no_scan')
    else if (!result.ok) this.scanError = this.word('extra.scan_error')
    // No answer says nothing about the networks: the list stays as it was.
    if (result) {
      this.networks = result.networks ?? []
      this.cable = result.ethernet?.carrier ? result.ethernet.address : null
    }
    const current = this.selectedNetwork
    if (!current) this.showPassword = false
    // A key typed for a protected network never stands in the row of an open one of that name.
    else if (this.password && !this.needsPassword(current)) {
      this.selected = null
      this.clearPassword()
    }
  }

  @Watch('client')
  private clearPassword () {
    this.generation++
    this.password = ''
    this.passwordError = null
    this.showPassword = false
    this.plainAsk = null
  }

  choose (n: SetupNetwork) {
    if (this.selected !== n.ssid) {
      this.selected = n.ssid
      this.clearPassword()
    }
    this.addressAdvice = null
    this.writeError = null
    this.$nextTick(() => {
      const copy = this.$el.querySelector('.copy')
      if (copy) copy.scrollTop = 0
      this.$el.querySelector<HTMLElement>(this.needsPassword(n) ? '.muon-setup-steps__join input' : 'h1')?.focus({ preventScroll: true })
    })
  }

  get unreachableMessage () {
    return setupState.unreachable && !this.writeError ? this.cannotReach : ''
  }

  private get cannotReach (): string {
    return this.$t('app.muon.setup.reconnecting.unreachable', { name: this.name }).toString()
  }

  /** Start's claim got no answer: it is made again until one comes. A claim twice does no harm. */
  private claimAgain: ReturnType<typeof setTimeout> | null = null

  /** Posts a write, and says why it was refused. Resolves to whether it went through. */
  async write (path: string, body: Record<string, unknown> = {}, opts?: PostOptions): Promise<boolean> {
    if (this.busy) return false
    this.busy = true
    this.addressAdvice = null
    this.writeError = null
    try {
      const cursor = this.cursor
      const generation = this.generation
      let result: SetupResult | null = await this.client.post(path, body, opts)
      // The printer noted something of its own meanwhile (its clock, a renewal). On the same step the answer still holds.
      if (result?.error?.code === 'stale_rev' && this.cursor === cursor) {
        if (body.psk && generation !== this.generation) return false
        result = await this.client.post(path, body, opts)
      }
      // No answer: the next state says what happened.
      if (!result) return true
      if (result.ok) return true
      // Another device is at it, or the printer asks first: that has a card of its own.
      if (!setupState.gate) this.refusedResult(result)
      return false
    } catch (error) {
      this.refused(error)
      return false
    } finally {
      this.busy = false
    }
  }

  /**
   * The claim comes first: the printer then knows this page by name, on every write after it. The language goes with the
   * first thing the person sets (`withLanguage`), so that a page that is left before leaves the printer as it was, free
   * for any other device.
   */
  async start (automatic = false) {
    if (this.gone || this.busy || (this.screen !== 'S1' && this.screen !== 'S9w')) return
    if (this.claimAgain !== null) clearTimeout(this.claimAgain)
    this.claimAgain = null
    this.busy = true
    this.addressAdvice = null
    this.writeError = null
    try {
      if (!this.later) {
        const { client, screen, lastPrinter } = this
        await loadWalk()
        if (!this.later || this.gone || client !== this.client || screen !== this.screen ||
          lastPrinter !== this.lastPrinter || (automatic && !this.autoStart)) return
      }
      const claimed = await this.client.claimDriver()
      if (!claimed) {
        this.writeError = this.cannotReach
        if (!this.gone) this.claimAgain = setTimeout(() => { this.claimAgain = null; this.start() }, POLL_INTERVAL_MS)
      } else if (!claimed.ok && !setupState.gate) this.refusedResult(claimed)
      // The clock and time zone: only this page knows the owner's (02 §5.4). Nothing waits for it.
      else if (claimed.ok) this.client.postClock()
    } catch (error) {
      this.refused(error, true)
    } finally {
      this.busy = false
    }
  }

  /** The first step, answered for the person before the one they chose. */
  async withLanguage (): Promise<boolean> {
    if (this.state?.steps.language.status !== 'pending') return true
    return this.write('language', { code: pageLanguageFor(this.state, this.languages, navigator.languages ?? [navigator.language], null) })
  }

  /** Ends the set-up, once: the printer then only waits for the first press of its knob. */
  async finish () {
    this.finishFailed = false
    if (!holdsSetup(setupState.state, setupState.local)) return
    // The write that brought the page here is still on its way back.
    if (this.busy) { this.finishNext = true; return }
    const sent = await this.write('finish')
    // It was let through but nothing came of it, or it was refused.
    if (!sent) this.finishFailed = true
    else setTimeout(() => { if (!this.gone && this.screen === 'S7f') this.finishFailed = true }, 15000)
  }

  private finishNext = false

  @Watch('busy')
  onBusy (busy: boolean) {
    if (busy || !this.finishNext) return
    this.finishNext = false
    if (this.screen === 'S7f') this.finish()
  }

  calibrateLater () {
    return this.write('skip', { step: 'ready' })
  }

  async join (n: SetupNetwork) {
    if (this.busy || this.checking || this.plainAsk) return
    if (this.needsPassword(n) && !validPsk(this.password)) {
      this.passwordError = this.word('extra.length')
      return
    }
    this.showPassword = false
    // A password this page cannot send encrypted: ask first, every time (KAN-12698).
    if (this.needsPassword(n) && this.client.sendsPlain?.()) {
      this.checking = true
      const generation = this.generation
      const blocked = browserForbidsPlain()
      const found = blocked ? 'match' : await this.whoIsThere()
      this.checking = false
      if (generation !== this.generation || this.screen !== 'S3') return
      if (found === 'mismatch') {
        this.clearPassword()
        this.writeError = this.notSent(found)
        return
      }
      this.plainAsk = { network: n, blocked, unconfirmed: found !== 'match' }
      return
    }
    await this.sendJoin(n)
  }

  cancelPlain () {
    this.clearPassword()
  }

  takeWay (way: string) {
    this.clearPassword()
    this.$emit('encrypted-way', way)
  }

  /** "Send anyway": this one join, once, if the address is still this printer's. */
  async sendPlainly () {
    const ask = this.plainAsk
    this.plainAsk = null
    if (!ask || ask.blocked) return
    const generation = this.generation
    this.checking = true
    const found = await this.whoIsThere()
    this.checking = false
    if (generation !== this.generation || this.screen !== 'S3') return
    if (found === 'mismatch' || (found !== 'match' && !ask.unconfirmed)) {
      this.clearPassword()
      this.writeError = this.notSent(found)
      return
    }
    await this.sendJoin(ask.network, { plainConfirmed: true })
  }

  private whoIsThere (): Promise<PrinterCheck> {
    return this.checkPrinter ? this.checkPrinter().catch(() => 'unknown' as const) : Promise.resolve('match')
  }

  private notSent (found: PrinterCheck): string {
    if (found === 'mismatch') return this.word('extra.changed')
    return this.word('extra.not_sent', { warning: unconfirmedText(this.name) })
  }

  private async sendJoin (n: SetupNetwork, opts?: PostOptions) {
    const generation = this.generation
    if (!await this.withLanguage() || generation !== this.generation || this.screen !== 'S3') return
    const psk = this.password
    this.clearPassword()
    const rev = this.state?.rev ?? null
    const sent = await this.write('network', {
      kind: 'wifi',
      ssid: n.ssid,
      hidden: false,
      security: n.security,
      ...(this.needsPassword(n) ? { psk } : {}),
      region: null,
      eap: null
    }, opts)
    // A printer that repeats the password in its refusal is not quoted.
    if (psk && this.writeError?.includes(psk)) this.writeError = this.word('extra.refused_key')
    if (sent) setLocal({ joinRev: rev })
  }

  async useCable () {
    if (!await this.withLanguage()) return
    const rev = this.state?.rev ?? null
    if (await this.write('network', { kind: 'ethernet' })) setLocal({ joinRev: rev })
  }

  cancelJoin () {
    return this.write('network/cancel', {}, { rev: false })
  }

  async skipNetwork () {
    if (!await this.withLanguage()) return
    if (await this.write('skip', { step: 'network' })) this.confirmSkip = false
  }

  pickRegion (event: Event) {
    this.regionPicked = (event.target as HTMLSelectElement).value
  }

  confirmRegion () {
    if (this.regionCountry) return this.write('region', { country: this.regionCountry })
  }

  /** Back to the list, with the same network open and its password field empty. */
  tryAgain () {
    const ssid = this.network.error?.detail?.ssid
    setLocal({ joinRev: null })
    if (typeof ssid === 'string') this.selected = ssid
    this.showPassword = false
  }

  chooseAnother () {
    setLocal({ joinRev: null })
    this.selected = null
    this.showPassword = false
  }

  acknowledge () {
    setLocal({ joinRev: null })
  }

  goBack () {
    if (this.previous) return this.write('goto', { step: this.previous })
  }

  saveName () {
    const name = this.nameDraft.trim()
    if (name) return this.write('name', { name })
  }

  async installUpdate () {
    const sent = await this.write('update', { action: 'install' })
    // Install restarts the printer: a Bluetooth link that drops after this is expected.
    if (sent) this.$emit('installing')
    return sent
  }

  updateLater () {
    return this.write('update', { action: 'later' })
  }

  chooseRemote (mode: RemoteMode) {
    return this.write('remote', { mode })
  }

  /** Back from the code: stop linking, and go back to the choice. */
  cancelLink () {
    return this.write('remote/cancel', {}, { rev: false })
  }

  skipReadyItem (item: string) {
    return this.write('ready', { action: 'skip', item })
  }
}

</script>

<style scoped>
.muon-setup-steps { display: contents; }
.muon-setup-steps > [role] { padding: 8px 16px; }
.muon-setup-steps a { color: var(--accent); }
</style>
