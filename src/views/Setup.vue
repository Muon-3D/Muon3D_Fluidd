<template>
  <div class="muon-setup setup-shell">
    <header class="muon-setup__header">
      <label
        v-if="languages.length > 1"
        class="muon-setup__language"
      >
        <span class="muon-setup__visually-hidden">{{ $t('app.muon.setup.language') }}</span>
        <select
          :value="pageLanguage"
          @change="onLanguageChange"
        >
          <option
            v-for="language in languages"
            :key="language.code"
            :value="language.code"
          >{{ language.endonym }}</option>
        </select>
      </label>
      <setup-stop
        class="muon-setup__stop"
        :button="heldHere || unavailable"
        :client="client"
        :name="state ? state.printer.name : ''"
      />
    </header>

    <div
      v-if="showReconnecting"
      role="status"
      aria-live="polite"
      class="muon-setup__status"
    >
      {{ $t('app.muon.stage.reconnecting.title', { name: printerName }) }}
      <template v-if="showCheckScreen">
        {{ $t('app.muon.stage.reconnecting.check_screen', { name: printerName, ssid: hotspotSsid }) }}
      </template>
    </div>
    <setup-moving
      v-if="moving"
      class="muon-setup__moving"
      :can-open="answers && !!itsPage"
      :key-open="answers"
      key-too
      @open="openPrinterPage"
    />

    <setup-frame
      v-if="unavailable"
      key="unavailable"
      view="none"
      tid="setup-unavailable"
      :closable="false"
    >
      <template #title>
        {{ $t('app.muon.stage.unavailable.title') }}
      </template>
      <template #sub>
        {{ $t('app.muon.stage.unavailable.body') }}
      </template>
      <template #main>
        <a
          class="muon-setup__open"
          :href="fluiddUrl"
        >{{ $t('app.muon.stage.unavailable.open') }}</a>
      </template>
      <template #quiet>
        <button
          type="button"
          data-tid="setup-unavailable-again"
          @click="client.get()"
        >
          {{ $t('app.muon.stage.gate.again') }}
        </button>
      </template>
    </setup-frame>
    <setup-frame
      v-else-if="(screen === 'S0' && !returningToWifi) || leaving"
      key="connecting"
      view="search"
      :screen="preparing ? 'preparing' : 'connecting'"
      tid="setup-connecting"
      :closable="false"
    >
      <template #title>
        {{ $t(preparing ? 'app.muon.stage.connecting.preparing' : 'app.muon.stage.connecting.title') }}
      </template>
      <template
        v-if="waitedLong && !preparing"
        #sub
      >
        {{ $t('app.muon.stage.connecting.stay_on_wifi', { ssid: hotspotSsid }) }}
      </template>
      <template
        v-if="preparingLong"
        #main
      >
        <a
          class="muon-setup__open"
          data-tid="setup-preparing-exit"
          :href="fluiddUrl"
        >{{ $t('app.muon.setup.open_printer') }}</a>
      </template>
    </setup-frame>
    <setup-frame
      v-else-if="screen === 'S10'"
      key="ready"
      view="ready"
      :step="5"
      :name="printerName"
      :closable="false"
    >
      <template #title>
        {{ printerName }}
      </template>
      <template #sub>
        {{ $t('app.muon.stage.done.ready') }}
      </template>
      <template #main>
        <a
          class="muon-setup__open"
          :href="fluiddUrl"
        >{{ $t('app.muon.setup.open', { name: printerName }) }}</a>
      </template>
    </setup-frame>
    <setup-wifi-steps
      v-else
      :client="client"
      :check-printer="checkPrinter"
      :reconnecting="showReconnecting"
      press-start
    >
      <template
        v-if="screen === 'S1' && !onlySetup"
        #start
      >
        <a
          class="muon-setup__open"
          :href="fluiddUrl"
        >{{ $t('app.muon.setup.open', { name: printerName }) }}</a>
      </template>
      <template
        v-if="screen === 'S8'"
        #done
      >
        <a
          class="muon-setup__open"
          :href="fluiddUrl"
        >{{ $t('app.muon.setup.open', { name: printerName }) }}</a>
      </template>
      <template #elsewhere>
        <div class="note">
          {{ $t('app.muon.setup.continue_on_printer', { name: printerName }) }}
        </div>
      </template>
    </setup-wifi-steps>
  </div>
</template>

<script lang="ts">
import { Component, Vue, Watch } from 'vue-property-decorator'
import { loadLocaleMessagesAsync } from '@/plugins/i18n'
import { setupClient, type SetupClient } from '@/services/muon-setup/client'
import { pageLanguageFor } from '@/services/muon-setup/language'
import { isMeant, readWho, type Who } from '@/services/muon-setup/route'
import { screenFor, type ScreenId } from '@/services/muon-setup/screen'
import { frameSteps, type FrameStep } from '@/services/muon-setup/steps'
import { setupState } from '@/services/muon-setup/state'
import type { SetupOptions, SetupState } from '@/services/muon-setup/types'
import '@/components/muon-setup/stage-words'
import SetupFrame from '@/components/muon-setup/SetupFrame.vue'
import SetupMoving from '@/components/muon-setup/SetupMoving.vue'
import SetupStop from '@/components/muon-setup/SetupStop.vue'
import { OPENS_WITHIN_MS, SetupVisit, frontPage, mayBeMoving, moveToNormalPage, openOwnPage, ownPage, readUntilAnswered, type SetupPrinter, type SetupVisitIs } from '@/services/muon-setup/arrival'
import { statedSuffix } from '@/services/muon-setup/waiting'
import SetupWifiSteps from '@/components/muon-setup/SetupWifiSteps.vue'

/** The reconnect banner shows after 2 s without the printer (05 §4)... */
const BANNER_AFTER_MS = 2000
/** ...and after 30 s adds "Check the printer's screen". */
const CHECK_SCREEN_AFTER_MS = 30000
/** S0 adds its Wi-Fi reminder after 10 s. */
const S0_HINT_AFTER_MS = 10000

@Component<Setup>({
  components: { SetupMoving, SetupFrame, SetupStop, SetupWifiSteps },
  metaInfo () {
    return {
      title: this.$t('app.muon.setup.title', { name: this.printerName }).toString()
    }
  }
})
export default class Setup extends Vue {
  now = Date.now()
  mountedAt = Date.now()
  languages: SetupOptions['languages'] = []
  /** The switcher's choice, before the language step is done. */
  chosenLanguage: string | null = null
  private ticker: number | null = null

  get state (): SetupState | null {
    return setupState.state
  }

  get unavailable (): boolean {
    return setupState.unavailable
  }

  /** Since when it has been finding out whether it is new: `pending`, or an early `complete`. */
  get preparingSince (): number | null {
    return setupState.pendingSince ?? setupState.completeSince
  }

  /** It is preparing, which is not an error. */
  get preparing (): boolean {
    return this.preparingSince !== null && !setupState.state
  }

  /** It has been preparing for a while: offer the way out (counted from the first such answer). */
  get preparingLong (): boolean {
    return this.preparing && this.now - (this.preparingSince as number) >= S0_HINT_AFTER_MS
  }

  get screen (): ScreenId {
    return screenFor(setupState.state, setupState.local, setupState.gate)
  }

  private visit = new SetupVisit()
  visitIs: SetupVisitIs = 'open'
  /** This page's own address is being asked whether it opens the printer's page, or is going there. */
  asking = false
  /**
   * The stop is drawn, and somebody may be aiming at it: from here on this page never moves by itself. "Open" is there for
   * the person.
   */
  stays = false

  /** Software without a phone set-up has the stop drawn as well. */
  @Watch('unavailable', { immediate: true })
  onUnavailable (unavailable: boolean) {
    if (unavailable) this.stays = true
  }

  get leaving (): boolean {
    return this.asking && !this.stays
  }

  /** What of the printer's state the visit is judged by. */
  get visitFacts (): string {
    const state = setupState.state
    return `${state?.state} ${state?.needs_press} ${state?.driver?.client_id} ${setupState.local.changingWifi}`
  }

  @Watch('visitFacts', { immediate: true })
  async onVisitFacts () {
    this.visitIs = this.visit.see(setupState.state, setupState.local)
    // Set up, and not by this visit: the page is no set-up's, and the printer's own page takes its place.
    if (this.visitIs === 'set-up-already' && !this.asking && !this.stays) {
      this.asking = true
      // The question before the move and the move itself have these seconds together.
      const timer = window.setTimeout(() => { this.stays = true }, OPENS_WITHIN_MS)
      // The state is shared with the printer Control has open: this address says it once more before the page moves.
      const state = await this.client.get()
      this.asking = !this.gone && !this.stays && state?.state === 'complete' &&
        await moveToNormalPage(this.itself, () => !this.stays && !this.gone)
      window.clearTimeout(timer)
      // Not set up after all: then no stop was drawn, and nothing is settled.
      if (!this.asking && this.visitIs === 'set-up-already') this.stays = true
    }
  }

  get moving (): boolean {
    return !this.heldHere && !this.leaving && mayBeMoving(setupState.state)
  }

  /** The printer is heard just now. */
  get answers (): boolean {
    return !setupState.unreachable && setupState.disconnectedSince === null
  }

  /** Who answered at this address when the page opened. */
  private opened: Promise<Who> | null = null
  private gone = false

  /**
   * Who is at this address now, asked before a Wi-Fi password: every printer has the same address on its own Wi-Fi. Where
   * nobody said who it is when the page opened, the first answer counts from then on, and is no proof itself.
   */
  async checkPrinter (): Promise<'match' | 'mismatch' | 'unknown'> {
    const opened = await this.opened
    const now = await readWho('')
    if (opened?.suffix || opened?.id) return isMeant(opened, now)
    this.opened = Promise.resolve(now)
    return 'unknown'
  }

  /** The page was shown, hidden or left: what an earlier return still waits for ends. */
  private returns = 0

  /** Back on a page left open: its state is read again. */
  async comeBack () {
    const mine = ++this.returns
    if (document.visibilityState === 'hidden') return
    const ended = this.visit.ended
    // Judged anew only where the printer answered: the state held is from before.
    if (!await readUntilAnswered(() => this.client.get(), () => mine === this.returns && !this.unavailable)) return
    if (ended) this.visit.again(setupState.local)
    await this.onVisitFacts()
  }

  /** The printer this page came from, by the state it gave. */
  get itself (): SetupPrinter {
    return { name: this.state?.printer?.name, suffix: statedSuffix(this.state) }
  }

  /** Its normal page. Null where this address has none for it. */
  get itsPage (): string | null {
    return ownPage(this.itself)
  }

  openPrinterPage () {
    openOwnPage(this.itself)
  }

  /** Set up already, and this address cannot open its page: said here, with the stop. */
  get heldHere (): boolean {
    return this.visitIs === 'set-up-already' && !this.leaving
  }

  get client (): SetupClient {
    return setupClient()
  }

  /** Until its set-up is through it takes nothing else, so its full page has nothing to show. */
  get onlySetup (): boolean {
    return !!this.state?.capabilities?.app_setup
  }

  // Let the mounted walkthrough show its connecting card during a Wi-Fi interruption.
  returningToWifi = false

  @Watch('screen')
  onScreen (screen: ScreenId, before: ScreenId) {
    this.returningToWifi = screen === 'S0' && before === 'S3'
  }

  get steps (): FrameStep[] {
    // The printer can still add or hide steps. Only count those reached, including in the phone dots.
    return frameSteps(this.state, this.screen).filter(step => step.status !== 'todo')
  }

  get printerName (): string {
    return this.state?.printer.name ?? 'Muon3D'
  }

  get hotspotSsid (): string {
    return this.state?.hotspot.ssid ?? 'Muon-…'
  }

  /**
   * The printer's full page. A plain link, which loads Fluidd fresh (05 §2);
   * a captive-portal window ignores new windows, so no target.
   */
  get fluiddUrl (): string {
    return this.itsPage ?? frontPage().href
  }

  get pageLanguage (): string {
    return pageLanguageFor(
      this.state,
      this.languages.map(l => l.code),
      navigator.languages ?? [navigator.language],
      this.chosenLanguage
    )
  }

  get disconnectedFor (): number {
    const since = setupState.disconnectedSince
    return since === null ? 0 : this.now - since
  }

  get showReconnecting (): boolean {
    return this.state !== null && this.disconnectedFor >= BANNER_AFTER_MS
  }

  get showCheckScreen (): boolean {
    return this.disconnectedFor >= CHECK_SCREEN_AFTER_MS
  }

  get waitedLong (): boolean {
    return this.now - this.mountedAt >= S0_HINT_AFTER_MS
  }

  // Only the one locale file, and never config/onLocaleChange, which blanks
  // App.vue while it loads (05 §9).
  @Watch('pageLanguage', { immediate: true })
  onPageLanguage (language: string) {
    loadLocaleMessagesAsync(language)
  }

  onLanguageChange (event: Event) {
    this.chooseLanguage((event.target as HTMLSelectElement).value)
  }

  async chooseLanguage (code: string) {
    this.chosenLanguage = code
    if (this.state?.steps.language.status === 'pending') {
      await setupClient().post('language', { code }).catch(() => null)
    }
  }

  async loadLanguages () {
    try {
      this.languages = (await setupClient().options()).languages ?? []
    } catch { /* no muon_setup yet, or the printer is away: no switcher */ }
  }

  created () {
    // The page's own client, not Fluidd's socket: it must never run appInit
    // or switch printers (05 §2).
    setupClient().start()
    setupClient().learnPrinter?.()
    this.opened = readWho('')
    this.loadLanguages()
    this.ticker = window.setInterval(() => { this.now = Date.now() }, 1000)
    document.addEventListener('visibilitychange', this.comeBack)
  }

  destroyed () {
    this.gone = true
    this.returns++
    document.removeEventListener('visibilitychange', this.comeBack)
    setupClient().stop()
    if (this.ticker !== null) window.clearInterval(this.ticker)
  }
}
</script>

<style scoped>
.muon-setup { color: #f4f6f6; }
.muon-setup__header { display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: 12px; padding-inline: 16px; }
.muon-setup__language select { color: inherit; appearance: auto; min-height: 44px; max-width: 100%; }
.muon-setup__language option { color: CanvasText; background: Canvas; }
.muon-setup__stop, .muon-setup__moving { background: var(--m3d-surface); color: var(--m3d-text); }
.muon-setup__status { padding: 8px 16px; }
.muon-setup__visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
</style>
