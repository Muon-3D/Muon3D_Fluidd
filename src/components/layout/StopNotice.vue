<template>
  <div
    v-if="state.phase !== 'idle'"
    class="stop-notice"
    :class="[`stop-notice--${loud ? 'failed' : state.phase}`, { 'stop-notice--beside': beside, 'stop-notice--fallback': !verdict }]"
    :role="loud ? 'alert' : 'status'"
    :aria-live="loud ? 'assertive' : 'polite'"
    data-tid="stop-notice"
  >
    <span
      v-if="state.phase === 'sending' && !loud"
      class="stop-notice__dot"
    />
    <frame-icon
      v-else
      :name="state.phase === 'stopped' && !beside ? 'check' : 'alert'"
      class="stop-notice__icon"
    />
    <div
      ref="words"
      class="stop-notice__text"
      :class="{ 'stop-notice__text--paired': verdict }"
    >
      <strong>{{ said.title }}</strong>
      <span
        v-if="beside"
        data-tid="stop-silent"
      >Another printer saved for this entry hasn't answered.</span>
      <span v-if="said.detail">{{ said.detail }}</span>
      <span v-if="state.socketOther && state.why !== 'taken' && !saidDifferent && !nameless">{{ otherThere }}</span>
      <span
        v-if="also"
        data-tid="stop-also"
      >{{ also }}</span>
      <span v-if="after">{{ after }}</span>
    </div>
    <div
      hidden
      aria-hidden="true"
      class="stop-notice__more"
    >
      <small v-if="secondLine">{{ secondLine }}</small>
      <span>↕ More</span>
    </div>
    <div
      v-if="verdict"
      hidden
      aria-hidden="true"
      class="stop-notice__strip"
    >
      <b>{{ verdict }}</b>
      <bdi v-if="state.phase !== 'none'">{{ state.printerName }}</bdi>
      <small v-if="secondLine">{{ secondLine }}</small>
    </div>
    <button
      v-if="failed && state.why !== 'unsent'"
      v-stop-on-landing
      v-stop-press="aim"
      type="button"
      class="cbtn cbtn--danger"
      data-tid="stop-try-again"
    >
      Try again
    </button>
    <button
      v-if="beside && state.mayDeny"
      type="button"
      class="cbtn"
      data-tid="stop-not-mine"
      @click="notMine"
    >
      The other one isn't my printer
    </button>
    <button
      v-if="state.phase !== 'sending'"
      type="button"
      class="stop-notice__close"
      aria-label="Close"
      data-tid="stop-close"
      @click="close"
    >
      <frame-icon
        name="x"
        small
      />
    </button>
  </div>
</template>

<script lang="ts">
import { stopOnLanding } from '@/directives/stop-on-landing'
import stopPress from '@/directives/stop-press'
import { watchEffect } from 'vue'
import { Component, Vue, Watch } from 'vue-property-decorator'
import { dismissStop, stopNotMine, stopShown, stopState, tryStopAgain } from '@/services/control/emergency-stop'
import { STRANGER_THERE, agreedWords, notConfirmedYet, otherAtAddress, savedThereNow, stripVerdict } from './stop-words'
import { isManagedApiUrl } from '@/services/muon-cloud/origin'
import { allowsCredentialsTo } from '@/services/printer-credentials'
import { PRODUCT_FULL } from '@/services/suite/product-name'

/** "Stopped" and "No printer is open" go by themselves; a failure, or another printer that has not answered, stays until it is read. */
const SHOWS_MS = 6000

/**
 * What became of an emergency stop, over everything else on every page (KAN-12607): on its way, stopped on the printer's
 * own word, or, loudly, not stopped and what to do now. One at a time, for the last press.
 */
@Component({ directives: { stopOnLanding, stopPress } })
export default class StopNotice extends Vue {
  private stopWatchingRoom?: () => void
  state = stopState
  timer: number | null = null

  get failed (): boolean {
    return this.state.phase === 'failed'
  }

  /** Said as a failure: it is one, or nothing from this page could reach the printer as it was pressed (KAN-14730). */
  get loud (): boolean {
    return this.failed || (this.state.phase === 'sending' && this.state.noWay)
  }

  /** This one has stopped, and another one its entry was once taken for has not answered (KAN-13412). */
  get beside (): boolean {
    return this.state.phase === 'stopped' && this.state.silentOther
  }

  get secondLine (): string {
    if (this.loud) return 'Switch it off at the power'
    return this.beside ? 'Another printer: no answer' : ''
  }

  // A missing strip leaves the original notice text in place.
  get verdict (): string {
    try { return stripVerdict(this.state) } catch { return '' }
  }

  get title (): string {
    const name = this.state.printerName
    if (this.state.phase === 'sending') return `Sending the stop to ${name}…`
    if (this.state.phase === 'stopped') return `Stopped ${name}`
    if (this.state.phase === 'none') return 'No printer is open'
    switch (this.state.why) {
      case 'unsent': return name && name !== 'the printer' ? `Couldn't send the stop to ${name}.` : "Couldn't send the stop."
      case 'unproven': return `NOT confirmed: sent to ${this.state.sentTo}, which did not say ${name === 'the printer' ? 'which printer it is' : `it's ${name}`}`
      case 'elsewhere': return this.state.newKnown
        ? `NOT confirmed: ${this.state.newName || 'another printer'} answers at ${name}'s address and took the stop`
        : this.state.newIdentity
          ? `NOT confirmed: a different printer is at ${name}'s address`
          : `NOT stopped: the stop reached a different printer, not ${name}`
      case 'denied': return `NOT stopped: another printer has ${name}'s address now`
      case 'unsettled': return `NOT confirmed: nothing says ${name} has stopped`
      case 'unconfirmed': return `NOT confirmed: ${name} has not answered the stop`
      default: return `The stop did NOT reach ${name}`
    }
  }

  /**
   * Whether this page offers a sign-in for the printer the stop was for, and has none: it is the printer the page is
   * on, at an address that has proved to be that printer, it asked for its own login, and this page may send a
   * password there.
   */
  get signInOffered (): boolean {
    const store = this.$store
    const url = this.state.apiUrl
    if (!this.state.proven || !store || !url || url !== store.state.config.apiUrl || isManagedApiUrl(url)) return false
    return store.state.socket.apiConnected && !store.getters['auth/getAuthenticated'] && allowsCredentialsTo(url)
  }

  get detail (): string {
    if (this.state.phase === 'sending') return ''
    if (this.state.phase === 'none') return 'Nothing was stopped. Open the printer first, or use the stop on its own screen if it shows one, or switch it off at the power.'
    const { printerName: name, otherPrinter: other, why } = this.state
    const Other = other && other[0].toUpperCase() + other.slice(1)
    if (this.state.phase === 'stopped') {
      return `It has to restart before it can do anything else.${Other ? ` ${Other}, now at its old address, took the stop too.` : ''}`
    }
    const took = this.state.newKnown ? '' : `It ${this.state.newName ? `calls itself ${this.state.newName} and ` : ''}took the stop. `
    if (why === 'elsewhere' && this.state.newIdentity) return `${took}If ${name} was installed afresh, this is that printer: look at it to be sure. If not, treat ${name} as still running: use the stop on its own screen if it shows one, or switch it off at the power.`
    if (why === 'elsewhere' && this.state.sentTo) return `${this.state.sentTo} answered as ${other}, not ${name}, and it took the stop. Treat ${name} as still running: use the stop on its own screen if it shows one, or switch it off at the power.`
    if (why === 'elsewhere') return `${Other} is at ${name}'s address now, and it took the stop. Treat ${name} as still running: use the stop on its own screen if it shows one, or switch it off at the power.`
    if (why === 'denied') return `Nothing was sent to that one. Treat ${name} as still running: use the stop on its own screen if it shows one, or switch it off at the power.`
    if (why === 'unsettled') return `The printer that had ${name}'s address before got the stop and stopped. If ${name} is another one, treat it as still running: use the stop on its own screen if it shows one, or switch it off at the power.`
    if (why === 'unproven' && this.state.answersAs) return `${this.state.answersAs} answers there. Use the stop on the printer's screen if it shows one, or switch it off at the power.`
    if (why === 'unproven' || why === 'unsent') return "Use the stop on the printer's screen if it shows one, or switch it off at the power."
    // It may have arrived: what to do, nearest first.
    if (why === 'unconfirmed') return 'Treat it as still running. Look at the printer, press stop again, or unplug it.'
    return 'Treat it as still running. Use the stop on its own screen if it shows one, or switch it off at the power.'
  }

  /** The printer met at this address before got the stop too, before the one that is there now said who it is (KAN-13412). */
  get also (): string {
    const { phase, alsoSent, printerName } = this.state
    if (alsoSent === null || !['stopped', 'failed'].includes(phase)) return ''
    return `${alsoSent || `The printer that had ${printerName}'s address before`} may have been stopped too.`
  }

  /** What is shown: the words agreed with the phone app where there are some (stop-words.ts). */
  get said (): { title: string, detail: string } {
    return agreedWords({ ...this.state, signIn: this.signInOffered }) ?? { title: this.title, detail: this.detail }
  }

  /** Another printer saved here answers at its address: the agreed words say so, and nothing beside them repeats it. */
  get savedThere (): boolean {
    return savedThereNow(this.state)
  }

  /** The agreed words already say that a different printer is at the address: nothing beside them repeats it. */
  get saidDifferent (): boolean {
    return this.said.detail.includes(otherAtAddress(this.state.printerName))
  }

  /** One nobody here knows took it there and gave no real name: nothing says it is another printer than this one. */
  get nameless (): boolean {
    return this.state.why === 'elsewhere' && this.state.newIdentity && !this.state.newKnown && !this.state.newName
  }

  get otherThere (): string {
    if (this.state.stranger && this.state.phase === 'stopped') return STRANGER_THERE
    return otherAtAddress(this.state.printerName, this.state.stranger ? '' : this.state.there)
  }

  /** Whether the failed press can still get there: never left to wonder about. */
  get after (): string {
    if (this.state.noWay && this.loud && (this.state.phase === 'sending' || this.state.trying) && this.state.why !== 'elsewhere') return 'Still trying.'
    if (!this.failed || this.state.why === 'unsent' || (this.savedThere && this.state.trying && this.state.why !== 'taken')) return ''
    if (!this.state.trying) return `${PRODUCT_FULL} has given up on this stop. It will not be sent later.`
    if (this.state.why === 'taken') return `${PRODUCT_FULL} is still asking there for ${this.state.printerName}.`
    // Already said in the headline where that is all there is to say.
    return this.state.why === 'unconfirmed' ? '' : notConfirmedYet(this.state.printerName, this.state.nothingSent)
  }

  @Watch('state.phase', { immediate: true })
  @Watch('state.silentOther')
  onPhase () {
    this.clear()
    // Something may still be running: that stays until it is read.
    if (this.beside) return
    if (this.state.phase === 'stopped' || this.state.phase === 'none') this.timer = window.setTimeout(dismissStop, SHOWS_MS)
  }

  mounted () {
    // Detached menus live under the shell. Observe only a pending change,
    // until Vuetify releases the last layer or the notice reverses it.
    const shell = this.$el.parentElement?.closest('.muon-shell')
    this.watchRoom()
    if (!shell) return
    watchEffect(cleanup => {
      const present = this.state.phase !== 'idle'
      if (shell.hasAttribute('data-notice-room') === present) return
      const pending = new MutationObserver(sync)
      function sync () {
        if (shell?.querySelector('.v-dialog--active, .menuable__content__active, .home-card-menu[data-pinned]')) return
        pending.disconnect()
        shell?.toggleAttribute('data-notice-room', present)
      }
      cleanup(() => pending.disconnect())
      pending.observe(shell, { subtree: true, childList: true, attributeFilter: ['class', 'data-pinned'] })
      sync()
    })
  }

  updated () { this.watchRoom() }

  @Watch('$route.fullPath')
  onPageChange () {
    if (this.$refs.words) (this.$el as HTMLElement).style.removeProperty('--notice-space')
    this.watchRoom()
  }

  watchRoom () {
    this.stopWatchingRoom?.()
    this.stopWatchingRoom = undefined
    const words = this.$refs.words as HTMLElement | undefined
    if (!words || typeof ResizeObserver === 'undefined') return
    const notice = this.$el as HTMLElement
    const fit = () => {
      if (getComputedStyle(notice).display !== 'grid') return
      // Use the page position so scrolling doesn't move the buttons under a press.
      const first = Array.from(document.querySelectorAll('.printers .printer-more')).find(el => el.getBoundingClientRect().width)
      const top = first?.getBoundingClientRect().top
      notice.style.setProperty('--notice-space', top == null ? '' : Math.floor(top + window.scrollY - notice.getBoundingClientRect().top - 4) + 'px')
      if (words.scrollHeight > words.clientHeight) notice.setAttribute('data-overflow', '')
    }
    const observer = new ResizeObserver(fit)
    document.querySelectorAll('.muon-main, .printers').forEach(el => observer.observe(el))
    for (const line of Array.from(words.children)) observer.observe(line)
    window.addEventListener('resize', fit)
    this.stopWatchingRoom = () => {
      window.removeEventListener('resize', fit)
      observer.disconnect()
    }
  }

  beforeDestroy () {
    this.stopWatchingRoom?.()
    this.clear()
  }

  clear () {
    if (this.timer !== null) window.clearTimeout(this.timer)
    this.timer = null
  }

  /** The printer of the press shown as the button goes down. */
  aim () {
    const target = stopShown()
    return Object.assign(() => tryStopAgain(target), { printer: target?.name })
  }

  notMine () {
    stopNotMine()
  }

  close () {
    dismissStop()
  }
}
</script>

<style lang="scss" scoped>
  // Above every dialog (Vuetify's start at 200) and the toast: nothing may cover this.
  .stop-notice {
    position: fixed;
    z-index: 10000;
    top: calc(var(--muon-bar-height, 64px) + 8px);
    left: 50%;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px 14px;
    width: max-content;
    max-width: min(620px, calc(100vw - 24px));
    padding: 14px 16px;
    border-radius: 18px;
    background: var(--m3d-raised, var(--m3d-surface));
    box-shadow: 0 0 0 1px var(--m3d-border-strong), var(--m3d-shadow-float);
    color: var(--m3d-text);
    font-size: 15px;
    transform: translateX(-50%);
  }

  // A phone's bar is 8px lower, and the notice keeps its place.
  @media (width < 600px) {
    .stop-notice {
      top: calc(var(--muon-bar-height, 56px) + 16px);
    }
  }

  .stop-notice--failed {
    width: min(620px, calc(100vw - 24px));
    background: color-mix(in srgb, var(--m3d-danger) 22%, var(--m3d-surface));
    box-shadow: 0 0 0 2px var(--m3d-danger), var(--m3d-shadow-float);
  }

  .stop-notice__text {
    display: flex;
    flex: 1 1 220px;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .stop-notice__icon {
    flex: none;
    color: var(--m3d-success);
  }

  .stop-notice--none .stop-notice__icon,
  .stop-notice--beside .stop-notice__icon {
    color: var(--m3d-warning);
  }

  .stop-notice--failed .stop-notice__icon {
    color: var(--m3d-danger);
  }

  .stop-notice__dot {
    flex: none;
    width: 12px;
    height: 12px;
    border-radius: 50%;
    background: var(--m3d-danger);
    animation: stop-notice-pulse 0.8s ease-in-out infinite alternate;
  }

  @keyframes stop-notice-pulse {
    from { opacity: 0.35; }
    to { opacity: 1; }
  }

  .stop-notice__close {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 36px;
    border-radius: 50%;
    color: var(--m3d-text-muted);
  }

  @media (prefers-reduced-motion: reduce) {
    .stop-notice__dot {
      animation: none;
    }
  }
</style>
