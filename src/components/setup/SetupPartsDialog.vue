<template>
  <m3-dialog
    :value="open"
    :title="dialogTitle"
    :max-width="380"
    close-label="Close"
    data-tid="setup-parts"
    @close="dismiss"
  >
    <p
      v-if="ready"
      class="setup-parts__hint"
      data-tid="setup-parts-ask"
    >
      {{ ask.line }}
    </p>

    <div
      v-show="!ready && steps.length"
      class="setup-parts"
    >
      <canvas
        ref="canvas"
        class="setup-parts__canvas"
        :width="pixels"
        :height="pixels"
        role="img"
        :aria-label="message.title"
        data-tid="setup-parts-canvas"
        :data-step="step"
        :data-running="running ? 'true' : 'false'"
      />
      <h3
        class="setup-parts__title"
        data-tid="setup-parts-title"
      >
        {{ message.title }}
      </h3>
      <p
        class="setup-parts__hint"
        data-tid="setup-parts-hint"
      >
        {{ message.hint }}
      </p>
      <ul
        class="setup-parts__list"
        data-tid="setup-parts-list"
      >
        <li
          v-for="s in steps"
          :key="s"
          class="setup-parts__item"
          :class="{ 'setup-parts__item--now': s === step }"
          :data-tid="`setup-parts-item-${s}`"
        >
          <span
            class="setup-parts__dot"
            aria-hidden="true"
          />
          {{ messages[s].title }}
        </li>
      </ul>
    </div>

    <!-- A print the printer is holding (KAN-13018): what else it waits for, and that an older printer starts by itself. -->
    <div
      v-if="held || otherMissing.length"
      class="setup-parts__held"
    >
      <p
        v-for="words in otherMissing"
        :key="words"
        class="setup-parts__title"
        data-tid="setup-parts-other"
      >
        {{ words }}
      </p>
      <p
        v-if="startsByItself"
        class="setup-parts__hint"
        data-tid="setup-parts-starts"
      >
        It starts by itself as soon as the part is fitted. Cancel first.
      </p>
      <p
        v-if="!linkUp"
        class="setup-parts__hint"
        role="alert"
        data-tid="setup-parts-lost"
      >
        Control has lost the printer, so it can't cancel from here. Use the printer's screen.
      </p>
    </div>

    <p
      v-if="open && !shows"
      class="setup-parts__hint"
      data-tid="setup-parts-gap"
    >
      Waiting for the printer.
    </p>

    <template
      v-if="ready || held || waiting"
      #actions
    >
      <template v-if="ready || waiting">
        <button
          type="button"
          class="cbtn cbtn--ghost"
          data-tid="setup-parts-not-now"
          @click="dismiss"
        >
          Not now
        </button>
        <button
          type="button"
          class="cbtn cbtn--primary setup-parts__go"
          data-tid="setup-parts-go"
          :disabled="!ready"
          @keydown="onGoKey"
          @click="onGo"
        >
          {{ ask.button }}
        </button>
      </template>
      <button
        v-else
        type="button"
        class="cbtn cbtn--danger"
        data-tid="setup-parts-cancel-print"
        :disabled="!linkUp"
        @click="cancelHeldPrint"
      >
        Cancel print
      </button>
    </template>
  </m3-dialog>
</template>

<script lang="ts">
import { Component, Vue, Watch } from 'vue-property-decorator'
import M3Dialog from '@/components/ui/M3Dialog.vue'
import { drawSetup, SETUP_MESSAGES, SETUP_THEMES, type SetupStep } from '@/services/setup-anim/setup-anim'
import { gateMissing, missingFor, stepToShow } from '@/services/setup-anim/parts'
import { clearPending, holdPrintStart, partsGate } from '@/services/setup-anim/gate'
import { EventBus } from '@/eventBus'
import { isActiveSlug } from '@/services/printer-pages'
import { missingForPrint, missingWords, PASSING, printBlock } from '@/services/setup-anim/print-block'
import { SocketActions } from '@/api/socketActions'

/** The keys that press a button. */
const PRESS_KEYS = ['Enter', ' ']

/** How long after a release its click may still come: on touch it follows later. */
const CLICK_WAIT_MS = 500

/** How long a waiting action stays on screen while the printer says nothing about its parts. */
const GAP_MS = 3000

/** The picture's side, in CSS pixels. */
const SIZE = 320

/**
 * The pop-up for an action that needs parts (KAN-6012). It opens when Control
 * asks for an action the printer's `m1_machine.missing` says needs parts, and
 * when the printer itself is holding a print for parts (`m1_machine.gate`). It
 * shows the setup animation for the first part still missing (one step at a
 * time), the step's words, and a checklist of every part missing. It follows the
 * printer live; when nothing is missing, an action asked for here is asked
 * about again ("Home now?") and runs only on that press (KAN-13018).
 * The drawing is the design lab's, drawn from here with Control's own colours.
 * With reduced motion it draws one still; the frame loop runs only while open.
 */
@Component({ components: { M3Dialog } })
export default class SetupPartsDialog extends Vue {
  /** The held print's pop-up as it was closed; it returns when what is missing changes. */
  closedHold = ''
  raf = 0
  t0 = 0
  /** Whether the frame loop is on (the pop-up open, motion allowed): for the specs. */
  running = false
  reduced = false
  media: MediaQueryList | null = null
  colours = { ...SETUP_THEMES.dark }
  /** Kept while the pop-up fades out, so it never shows an empty picture. */
  shownStep: SetupStep = 'toolhead'

  readonly pixels = Math.round(SIZE * (typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 3) : 1))
  readonly messages = SETUP_MESSAGES

  /** The pointer and press keys held down now. */
  pressed: string[] = []
  /** The last press began before the button was ready: its click does not count. */
  earlyPress = false
  pressTimer = 0
  /** Holding the pop-up open over a short gap in the printer's report. */
  holding = false
  gapTimer = 0

  get status (): unknown {
    return this.$store.state.printer.printer
  }

  get steps (): SetupStep[] {
    const pending = partsGate.pending
    if (pending) return missingFor(this.status, pending.action)
    return this.held ? gateMissing(this.status) : []
  }

  get step (): SetupStep | null {
    return stepToShow(this.steps)
  }

  get message () {
    return SETUP_MESSAGES[this.step ?? this.shownStep]
  }

  get machine (): { missing?: Record<string, unknown>, gate?: { action?: string, state?: string, missing?: unknown } | null, asks_before_start?: boolean } | null {
    return (this.status as { m1_machine?: any }).m1_machine ?? null
  }

  get linkUp (): boolean {
    return this.$store.state.socket?.open !== false
  }

  /**
   * An action held here whose last part is now fitted: the person is asked. Only while the printer is there to say
   * what is missing, and for a print only while it would take one.
   */
  get ready (): boolean {
    const pending = partsGate.pending
    if (!pending || !this.linkUp || !this.machine?.missing) return false
    if (missingFor(this.status, pending.action).length) return false
    return pending.action !== 'print' || !printBlock(this.status, this.$store.getters['printer/getPrinterState'])
  }

  /** The printer holds or runs a print: nothing waiting here may be asked about any more. */
  get printerHasPrint (): boolean {
    const state = (this.status as { print_stats?: { state?: string } }).print_stats?.state
    return !!this.machine?.gate || state === 'printing' || (state === 'paused' && partsGate.pending?.action !== 'resume')
  }

  /** Something here was waiting to be asked, and the printer has gone or has other work: that question is over. */
  get askIsOver (): boolean {
    return !!partsGate.pending && (!this.linkUp || this.printerHasPrint)
  }

  @Watch('askIsOver', { immediate: true })
  onAskIsOver (over: boolean) {
    if (over) clearPending()
  }

  /**
   * A waiting print whose pictured parts are all on and that still can't start (no filament, a fault): it is said and
   * let go, so that "Start printing now?" never turns up long afterwards. The printer's own short checks are waited out.
   */
  get stoppedByOther (): string | null {
    const pending = partsGate.pending
    if (!pending || pending.action !== 'print' || missingFor(this.status, 'print').length) return null
    return printBlock(this.status, this.$store.getters['printer/getPrinterState'], PASSING)
  }

  @Watch('stoppedByOther')
  onStoppedByOther (why: string | null) {
    if (!why) return
    clearPending()
    EventBus.$emit(why, { type: 'warning' })
  }

  get ask (): { line: string, button: string } {
    switch (partsGate.pending?.action) {
      case 'print': return { line: 'Start printing now? Check the plate is empty.', button: 'Start printing' }
      case 'resume': return { line: 'Resume now? Keep hands clear.', button: 'Resume' }
      default: return { line: 'Home now? Keep hands clear.', button: 'Home now' }
    }
  }

  /** A print the printer itself is holding. Its question, on a printer that asks, has its own dialog. */
  get heldByPrinter (): boolean {
    const gate = this.machine?.gate
    return !!gate && gate.action !== 'resume' && gate.state !== 'confirm'
  }

  /** Which hold this is: closing the pop-up holds until what is missing changes. */
  get holdKey (): string {
    const gate = this.machine?.gate as { missing?: unknown, since?: unknown } | null | undefined
    return gate ? JSON.stringify([gate.since ?? null, gate.missing ?? null]) : ''
  }

  /** Said on that printer's own pages, while it can be reached; never over All printers. */
  get onItsPage (): boolean {
    const route = this.$route as { name?: string | null, params?: { printer?: string } } | undefined
    const slug = route?.params?.printer
    return slug ? isActiveSlug(slug) : route?.name !== 'Printers'
  }

  get held (): boolean {
    return !partsGate.pending && this.heldByPrinter && this.linkUp && this.onItsPage && this.closedHold !== this.holdKey
  }

  /** What the held print waits for that has no picture: filament and faults. */
  get otherMissing (): string[] {
    const pictured = ['toolhead_disconnected', 'column_absent', 'column_unlocked', 'column_unknown', 'plate_absent']
    const codes = partsGate.pending?.action === 'print' ? this.machine?.missing?.print : this.held ? this.machine?.gate?.missing : null
    return missingForPrint(codes).filter(code => !pictured.includes(code)).map(missingWords)
  }

  /** A printer that doesn't ask starts a held print by itself. */
  get startsByItself (): boolean {
    return this.held && this.machine?.asks_before_start !== true
  }

  /**
   * A waiting print during the printer's short checks: it stays on screen with what it waits for, and its button off,
   * so nothing vanishes and returns under a click.
   */
  get checking (): boolean {
    return partsGate.pending?.action === 'print' && !this.ready && !this.steps.length && !this.stoppedByOther &&
      this.otherMissing.length > 0
  }

  get shows (): boolean {
    return this.steps.length > 0 || this.ready || this.held || this.checking
  }

  get open (): boolean {
    return this.shows || (this.holding && !!partsGate.pending)
  }

  /** The buttons stay, with Start off. */
  get waiting (): boolean {
    return this.checking || (this.open && !this.shows)
  }

  @Watch('shows')
  onShows (shows: boolean) {
    window.clearTimeout(this.gapTimer)
    this.holding = !shows && !!partsGate.pending
    if (this.holding) this.gapTimer = window.setTimeout(() => { this.holding = false }, GAP_MS)
  }

  onPressStart (e: Event) {
    const key = (e as KeyboardEvent).key
    if (e.type === 'keydown' && (!PRESS_KEYS.includes(key) || (e as KeyboardEvent).repeat)) return
    const id = e.type === 'keydown' ? key : 'pointer'
    if (!this.pressed.includes(id)) this.pressed.push(id)
    window.clearTimeout(this.pressTimer)
    this.earlyPress = !this.ready
  }

  onPressEnd (e: Event) {
    const id = e.type === 'keyup' ? (e as KeyboardEvent).key : 'pointer'
    this.pressed = this.pressed.filter(p => p !== id)
    // Kept for this release's click; given up on if none comes.
    window.clearTimeout(this.pressTimer)
    if (!this.pressed.length) this.pressTimer = window.setTimeout(() => { this.earlyPress = false }, CLICK_WAIT_MS)
  }

  /** A key held down repeats: a repeat is not a press. */
  onGoKey (e: KeyboardEvent) {
    if (e.repeat && PRESS_KEYS.includes(e.key)) e.preventDefault()
  }

  onGo () {
    if (!this.earlyPress) return this.goAhead()
    // Its one click has come. While still held, another may follow.
    if (!this.pressed.length) this.earlyPress = false
  }

  goAhead () {
    const pending = partsGate.pending
    if (!pending || !this.ready) return
    clearPending()
    // Asked again at the press: the printer may have changed since the question appeared.
    if (pending.action === 'print' && holdPrintStart(this.$store, pending.proceed)) return
    pending.proceed()
  }

  cancelHeldPrint () {
    SocketActions.printerPrintCancel()
  }

  get dialogTitle (): string {
    if (this.ready) return 'Everything is in place'
    if (!this.steps.length) return partsGate.pending?.action === 'print' ? 'Waiting to print' : 'Waiting for the printer'
    return this.steps.length > 1 ? 'Fit these parts first' : 'Fit this part first'
  }

  get dark (): boolean {
    return !!this.$vuetify?.theme?.dark
  }

  @Watch('step', { immediate: true })
  onStep (step: SetupStep | null) {
    if (step) this.shownStep = step
    this.redraw()
  }

  @Watch('open', { immediate: true })
  onOpen (open: boolean) {
    if (open) {
      this.$nextTick(() => this.start())
      return
    }
    this.stop()
  }

  /** Asking, there is no picture to move. */
  @Watch('ready')
  onReady (ready: boolean) {
    if (ready && this.pressed.length) this.earlyPress = true
    if (ready) this.stop()
    else if (this.open) this.$nextTick(() => this.start())
  }

  @Watch('dark')
  onTheme () {
    this.$nextTick(() => { this.readColours(); this.redraw() })
  }

  created () {
    if (typeof window !== 'undefined' && window.matchMedia) {
      this.media = window.matchMedia('(prefers-reduced-motion: reduce)')
      this.reduced = this.media.matches
      this.media.addEventListener?.('change', this.onMotionPreference)
    }
    // Captured on the window: a press counts from wherever it began.
    for (const type of ['pointerdown', 'keydown']) window.addEventListener(type, this.onPressStart, true)
    for (const type of ['pointerup', 'pointercancel', 'keyup']) window.addEventListener(type, this.onPressEnd, true)
  }

  beforeDestroy () {
    this.stop()
    window.clearTimeout(this.pressTimer)
    window.clearTimeout(this.gapTimer)
    this.media?.removeEventListener?.('change', this.onMotionPreference)
    for (const type of ['pointerdown', 'keydown']) window.removeEventListener(type, this.onPressStart, true)
    for (const type of ['pointerup', 'pointercancel', 'keyup']) window.removeEventListener(type, this.onPressEnd, true)
    // The pop-up is gone, so nothing could finish the request.
    clearPending()
  }

  onMotionPreference (e: MediaQueryListEvent) {
    this.reduced = e.matches
    if (this.open) this.start()
  }

  dismiss () {
    if (!partsGate.pending && this.heldByPrinter) this.closedHold = this.holdKey
    clearPending()
    this.stop()
  }

  /** Control's own colours: the dialog's text, muted text, accent and surface, light or dark. */
  readColours () {
    const canvas = this.$refs.canvas as HTMLCanvasElement | undefined
    const base = SETUP_THEMES[this.dark ? 'dark' : 'light']
    if (!canvas) { this.colours = { ...base }; return }
    const css = getComputedStyle(canvas)
    const read = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback
    this.colours = {
      ink: read('--m3d-text', base.ink),
      mute: read('--m3d-text-muted', base.mute),
      accent: read('--m3d-accent', base.accent),
      bg: read('--m3d-surface', base.bg)
    }
  }

  frame (t: number) {
    const canvas = this.$refs.canvas as HTMLCanvasElement | undefined
    const step = this.step
    if (!canvas || !step) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const scale = canvas.width / SIZE
    ctx.setTransform(scale, 0, 0, scale, 0, 0)
    drawSetup(ctx, step, t, {
      size: SIZE,
      theme: this.dark ? 'dark' : 'light',
      label: false,
      reducedMotion: this.reduced,
      ...this.colours
    })
  }

  /** One frame now, for a step or theme change (the loop draws the next one itself). */
  redraw () {
    if (this.open && this.$refs.canvas) this.frame(this.reduced ? 0 : performance.now() - this.t0)
  }

  /**
   * Runs the frame loop. The canvas is made when the dialog first opens, a
   * moment after `open`, so the loop waits for it; with reduced motion it
   * draws that one still and stops.
   */
  start () {
    this.stop()
    if (!this.open) return
    let ready = false
    this.running = !this.reduced
    const tick = (now: number) => {
      this.raf = 0
      if (!this.open) return
      if (this.$refs.canvas) {
        if (!ready) { ready = true; this.readColours(); this.t0 = now }
        this.frame(this.reduced ? 0 : now - this.t0)
        if (this.reduced) return
      }
      this.raf = requestAnimationFrame(tick)
    }
    this.raf = requestAnimationFrame(tick)
  }

  stop () {
    this.running = false
    if (this.raf) cancelAnimationFrame(this.raf)
    this.raf = 0
  }
}
</script>

<style lang="scss" scoped>
.setup-parts {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 6px;
}
// A press on the button while it is off lands on what is behind it, where it is still seen.
.setup-parts__go:disabled {
  pointer-events: none;
  opacity: 0.5;
}
.setup-parts__canvas {
  width: 100%;
  max-width: 320px;
  aspect-ratio: 1;
  border-radius: 12px;
}
.setup-parts__title {
  margin: 8px 0 0;
  font-size: 16px;
  font-weight: 600;
  color: var(--m3d-text);
}
.setup-parts__hint {
  margin: 0;
  font-size: 13px;
  color: var(--m3d-text-muted);
}
.setup-parts__list {
  align-self: stretch;
  margin: 12px 0 0;
  padding: 12px 0 0;
  list-style: none;
  border-top: 1px solid var(--m3d-border);
  text-align: left;
}
.setup-parts__item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 4px 0;
  font-size: 13px;
  color: var(--m3d-text-muted);
}
.setup-parts__item--now { color: var(--m3d-text); font-weight: 500; }
.setup-parts__dot {
  flex: none;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  border: 1.5px solid var(--m3d-text-subtle);
}
.setup-parts__item--now .setup-parts__dot {
  border-color: var(--m3d-accent);
  background: var(--m3d-accent);
}
</style>
