<template>
  <div class="muon-setup">
    <header class="muon-setup__header">
      <span class="muon-wordmark">MUON3D</span>
      <span
        v-if="state"
        class="muon-setup__printer"
      >{{ state.printer.display }}</span>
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
      class="muon-setup__status"
      role="status"
      aria-live="polite"
    >
      <p v-if="showReconnecting">
        {{ $t('app.muon.setup.reconnecting.title', { name: printerName }) }}
        <template v-if="showCheckScreen">
          {{ $t('app.muon.setup.reconnecting.check_screen', { name: printerName, ssid: hotspotSsid }) }}
        </template>
      </p>
    </div>

    <main
      class="muon-setup__body"
      :class="{ 'is-framed': framed }"
    >
      <setup-moving
        v-if="moving"
        class="muon-setup__moving"
        :can-open="answers && !!itsPage"
        :key-open="answers"
        key-too
        @open="openPrinterPage"
      />

      <!-- The printer answered, but its software has no phone setup. -->
      <setup-step-card
        v-if="unavailable"
        :title="$t('app.muon.setup.unavailable.title').toString()"
      >
        <p>{{ $t('app.muon.setup.unavailable.body') }}</p>
        <a
          class="muon-setup__open"
          :href="fluiddUrl"
        >{{ $t('app.muon.setup.open_printer') }}</a>
        <button
          type="button"
          class="lib-btn"
          data-tid="setup-unavailable-again"
          @click="client.get()"
        >
          {{ $t('app.muon.setup.gate.again') }}
        </button>
      </setup-step-card>

      <!-- S0: no footer until the printer answers. -->
      <setup-step-card
        v-else-if="(screen === 'S0' && !returningToWifi) || leaving"
        :title="$t(preparing ? 'app.muon.setup.connecting.preparing' : 'app.muon.setup.connecting.title').toString()"
        :sub="waitedLong && !preparing ? $t('app.muon.setup.connecting.stay_on_wifi', { ssid: hotspotSsid }).toString() : ''"
        data-tid="setup-connecting"
      >
        <v-progress-circular
          indeterminate
          color="primary"
          class="muon-setup__spinner"
        />
        <!-- A long wait for a pending printer: a way out of this page. -->
        <a
          v-if="preparingLong"
          class="muon-setup__open"
          data-tid="setup-preparing-exit"
          :href="fluiddUrl"
        >{{ $t('app.muon.setup.open_printer') }}</a>
      </setup-step-card>

      <setup-step-card
        v-else-if="screen === 'S10'"
        :title="$t('app.muon.setup.set_up.title', { name: printerName }).toString()"
      >
        <a
          class="muon-setup__open"
          :href="fluiddUrl"
        >{{ $t('app.muon.setup.open', { name: printerName }) }}</a>
      </setup-step-card>

      <template v-else>
        <setup-step-list
          v-if="framed"
          class="muon-setup__steps"
          :steps="steps"
        />
        <div class="muon-setup__card">
          <setup-wifi-steps
            :client="client"
            :check-printer="checkPrinter"
            press-start
          >
            <template #done>
              <a
                v-if="screen === 'S8'"
                class="muon-setup__open"
                :href="fluiddUrl"
              >{{ $t('app.muon.setup.open', { name: printerName }) }}</a>
            </template>
            <template #elsewhere>
              <p class="muon-setup__muted">
                {{ $t('app.muon.setup.continue_on_printer', { name: printerName }) }}
              </p>
            </template>
          </setup-wifi-steps>
          <!-- S1 offers the printer's full page too. -->
          <a
            v-if="screen === 'S1' && !onlySetup"
            class="muon-setup__open muon-setup__full"
            :href="fluiddUrl"
          >{{ $t('app.muon.setup.open', { name: printerName }) }}</a>
        </div>
      </template>
    </main>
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
import SetupStepCard from '@/components/muon-setup/SetupStepCard.vue'
import SetupStepList from '@/components/muon-setup/SetupStepList.vue'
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
  components: { SetupMoving, SetupStepCard, SetupStepList, SetupStop, SetupWifiSteps },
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

  /** The step list and card, once there is a step to show. */
  get framed (): boolean {
    return !this.unavailable && !this.leaving && this.screen !== 'S0' && this.screen !== 'S10'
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

<style lang="scss" scoped>
.muon-setup {
  max-width: 920px;
  margin: 0 auto;
  padding: 24px 16px;
  min-height: 100vh;
  color: var(--m3d-text);
}

.muon-setup__header {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 12px;
  margin-bottom: 24px;
}

.muon-setup__language {
  margin-left: auto;
}

.muon-setup__language select {
  min-height: 44px;
  color: inherit;
  background: transparent;
}

.muon-setup__moving {
  grid-column: 1 / -1;
}

.muon-setup__stop {
  margin-left: auto;
  align-self: center;
}

.muon-setup__language + .muon-setup__stop {
  margin-left: 0;
}

.muon-setup__visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
}

.muon-setup__body {
  max-width: 560px;
  margin: 0 auto;
  padding-top: 24px;

  &.is-framed {
    display: grid;
    grid-template-columns: 220px minmax(0, 560px);
    gap: 32px;
    max-width: none;
    align-items: start;
  }
}

.muon-setup__muted {
  color: var(--m3d-text-muted);
  font-size: var(--m3d-text-sm);
}

.muon-setup__open {
  display: inline-block;
  min-height: 44px;
  line-height: 44px;
}

.muon-setup__full {
  margin-top: 8px;
}

.muon-setup__spinner {
  margin: 8px 0;
}

@media (max-width: 1023px) {
  .muon-setup__body.is-framed {
    grid-template-columns: 180px minmax(0, 1fr);
    gap: 20px;
  }
}

@media (max-width: 699px) {
  .muon-setup {
    padding: 12px;
  }

  .muon-setup__body {
    padding-top: 8px;

    &.is-framed {
      grid-template-columns: minmax(0, 1fr);
      gap: 12px;
    }
  }
}

:root.m3d-reduced-motion {
  .muon-setup__spinner ::v-deep svg {
    animation: none;
  }
}
</style>
