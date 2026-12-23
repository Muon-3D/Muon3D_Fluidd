<template>
  <m3-dialog
    :value="open"
    :title="dialogTitle"
    :eyebrow="held ? printerName : ''"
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

    <!-- The printer's own question: everything is fitted, and it waits for a yes (KAN-13018). -->
    <template v-if="question">
      <p
        class="setup-parts__hint"
        data-tid="print-confirm-line"
      >
        Everything is in place. <b>{{ question.file }}</b>
      </p>
      <p
        v-if="refused"
        class="setup-parts__hint"
        role="alert"
        data-tid="print-confirm-refused"
      >
        {{ refused }}
      </p>
    </template>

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
      <p
        v-if="held && !mayAnswer"
        class="setup-parts__hint"
        data-tid="setup-parts-watching"
      >
        Someone who controls this printer can answer.
      </p>
    </div>

    <template
      v-if="ready || (held && mayAnswer)"
      #actions
    >
      <template v-if="ready">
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
          class="cbtn cbtn--primary"
          data-tid="setup-parts-go"
          @click="goAhead"
        >
          {{ ask.button }}
        </button>
      </template>
      <template v-else-if="question">
        <button
          type="button"
          class="cbtn cbtn--ghost"
          data-tid="print-confirm-cancel"
          @click="cancelHeldPrint"
        >
          Cancel
        </button>
        <button
          type="button"
          class="cbtn cbtn--primary"
          :disabled="sending"
          data-tid="print-confirm-start"
          @click="startHeldPrint"
        >
          Start printing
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
import { missingForPrint, missingWords, printBlock } from '@/services/setup-anim/print-block'
import { holdKey, holdsPrint, questionOf, sayYes, waitRanOut, type PrinterQuestion } from '@/services/setup-anim/question'
import { commandControlAvailableFor } from '@/mixins/typed-commands'
import { printerNameParts } from '@/util/printer-name'
import { SocketActions } from '@/api/socketActions'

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
 * The printer's own question ("Is the plate empty?") is asked here too, so there is one pop-up for a print that waits.
 * It is never answered for the person: no timer, nothing preselected, and the yes names the question on the screen.
 * The drawing is the design lab's, drawn from here with Control's own colours.
 * With reduced motion it draws one still; the frame loop runs only while open.
 */
@Component({ components: { M3Dialog } })
export default class SetupPartsDialog extends Vue {
  /** A yes is on its way, or was taken. */
  sending = false
  /** Why the printer didn't take the yes. */
  refused = ''
  /** This page saw the printer wait: only then is it news that the wait ran out. */
  sawHold = false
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
   * let go, so that "Start printing now?" never turns up long afterwards.
   */
  get stoppedByOther (): string | null {
    const pending = partsGate.pending
    if (!pending || pending.action !== 'print' || missingFor(this.status, 'print').length) return null
    return printBlock(this.status, this.$store.getters['printer/getPrinterState'])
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

  /** Which wait of the printer's this is. */
  get holdKey (): string {
    return holdKey(this.status)
  }

  /** Whose print waits. */
  get printerName (): string {
    return printerNameParts((this.$store.getters['config/getDisplayName'] as string | undefined) ?? '').name
  }

  /** Whoever may start a print here may answer for one that waits; anybody else sees it and can close it. */
  get mayAnswer (): boolean {
    return commandControlAvailableFor(this.$store)
  }

  get question (): PrinterQuestion | null {
    return this.held ? questionOf(this.status) : null
  }

  @Watch('question.id')
  onQuestion () {
    this.sending = false
    this.refused = ''
  }

  async startHeldPrint () {
    const question = this.question
    if (!question || this.sending || !this.mayAnswer) return
    this.sending = true
    this.refused = ''
    const refused = await sayYes(question.id)
    // Another question by now: this answer is not about it.
    if (!refused || this.question?.id !== question.id) return
    this.refused = refused
    this.sending = false
  }

  @Watch('holdKey', { immediate: true })
  onHold (key: string) {
    if (key) this.sawHold = true
  }

  /** The printer gave up waiting: said once, in its own reason, by a page that saw it wait. */
  get ranOut (): string | null {
    return waitRanOut((this.status as { print_stats?: { state?: string, message?: string } }).print_stats)
  }

  @Watch('ranOut')
  onRanOut (why: string | null) {
    if (!why || !this.sawHold || !this.onItsPage) return
    this.sawHold = false
    EventBus.$emit(why, { type: 'warning' })
  }

  /** Said on that printer's own pages, while it can be reached; never over All printers. */
  get onItsPage (): boolean {
    const route = this.$route as { name?: string | null, params?: { printer?: string } } | undefined
    const slug = route?.params?.printer
    return slug ? isActiveSlug(slug) : route?.name !== 'Printers'
  }

  get held (): boolean {
    return !partsGate.pending && holdsPrint(this.status) && this.linkUp && this.onItsPage && partsGate.closedHold !== this.holdKey
  }

  /** What the held print waits for that has no picture: filament and faults. */
  get otherMissing (): string[] {
    const pictured = ['toolhead_disconnected', 'column_absent', 'column_unlocked', 'column_unknown', 'plate_absent']
    const codes = partsGate.pending?.action === 'print' ? this.machine?.missing?.print : this.held ? this.machine?.gate?.missing : null
    return missingForPrint(codes).filter(code => !pictured.includes(code)).map(missingWords)
  }

  /** A printer that doesn't ask starts a held print by itself. */
  get startsByItself (): boolean {
    return this.held && !this.question && this.machine?.asks_before_start !== true
  }

  get open (): boolean {
    return this.steps.length > 0 || this.ready || this.held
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
    if (!this.mayAnswer) return
    SocketActions.printerPrintCancel()
  }

  get dialogTitle (): string {
    if (this.ready) return 'Everything is in place'
    if (this.question) return 'Is the plate empty?'
    if (!this.steps.length) return 'Waiting to print'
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
  }

  beforeDestroy () {
    this.stop()
    this.media?.removeEventListener?.('change', this.onMotionPreference)
    // The pop-up is gone, so nothing could finish the request.
    clearPending()
  }

  onMotionPreference (e: MediaQueryListEvent) {
    this.reduced = e.matches
    if (this.open) this.start()
  }

  dismiss () {
    if (this.held) partsGate.closedHold = this.holdKey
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
