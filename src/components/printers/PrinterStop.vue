<template>
  <span
    v-if="entry.section !== 'foreign'"
    class="pstop-wrap"
  >
    <button
      type="button"
      class="pstop"
      draggable="true"
      :aria-label="label"
      title="Emergency stop"
      :data-tid="`printer-stop-${printerKey}`"
      v-stop-press="aim"
      @click.stop.prevent
      @mousedown.stop
      @pointerdown="hold"
      @dragstart.stop.prevent
      @keydown.enter.stop="ignoreRepeat"
      @keydown.space.stop
    >
      STOP
    </button>
    <!-- In the dock the label's place is always there: an answer must not change the dock's height under a finger. -->
    <span
      v-if="docked && !stopped && !failed"
      class="pstop__failed pstop__unsaid"
      aria-hidden="true"
    >NOT confirmed</span>
    <span
      v-if="stopped"
      class="pstop__failed pstop__stopped"
      role="status"
      :data-tid="`stop-done-${printerKey}`"
    >Stopped</span>
    <span
      v-if="failed"
      class="pstop__failed"
      role="alert"
      :data-tid="`stop-failed-${printerKey}`"
    >NOT confirmed</span>
  </span>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import type { DirectoryEntry } from '@/services/muon-cloud/directory'
import { cardStopKey, cardStops, pressCardStop, twinMark } from '@/services/control/card-stop'
import { stopMarks } from '@/services/control/emergency-stop'
import stopPress from '@/directives/stop-press'

/**
 * The emergency stop on a printer's card or row (KAN-12733), as on the phone app. One press sends it: no question,
 * never disabled. StopNotice says within 2 s whether that printer confirmed it, and if it could not be reached,
 * to use its own screen or switch it off.
 */
@Component({ directives: { stopPress } })
export default class PrinterStop extends Vue {
  @Prop({ type: Object, required: true }) readonly entry!: DirectoryEntry
  @Prop({ type: String, required: true }) readonly name!: string
  @Prop({ type: String, default: '' }) readonly printerKey!: string

  /** The stop dock's own buttons are not listed again. */
  @Prop({ type: Boolean, default: false }) readonly docked!: boolean

  /** The printer the pointer went down on: the press is for that one, whatever the list does meanwhile. */
  /** It is printing or paused: the dock lists these first. */
  @Prop({ type: Boolean, default: false }) readonly printing!: boolean

  held: { entry: DirectoryEntry, name: string } | null = null

  created () {
    if (this.docked) return
    const self = this as PrinterStop
    cardStops.list.push({ uid: (this as any)._uid, get entry () { return self.entry }, get name () { return self.name }, get printing () { return self.printing } })
  }

  beforeDestroy () {
    const at = cardStops.list.findIndex(s => s.uid === (this as any)._uid)
    if (at >= 0) cardStops.list.splice(at, 1)
  }

  get label (): string {
    const mark = twinMark(this.entry, this.name)
    return `Emergency stop ${this.name}${mark ? `, ${mark}` : ''}`
  }

  get stopped (): boolean {
    return !!stopMarks.stopped[cardStopKey(this.entry)]
  }

  get failed (): boolean {
    return !!stopMarks.failed[cardStopKey(this.entry)]
  }

  /** Captured, so the release counts even when the card has moved from under the pointer. */
  hold (event: PointerEvent) {
    this.held = { entry: this.entry, name: this.name }
    try {
      (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId)
    } catch { /* a pointer already gone: the click still works */ }
  }

  /** A held Enter is one press. */
  ignoreRepeat (event: KeyboardEvent) {
    if (event.repeat) event.preventDefault()
  }

  /** The press is for the printer under the pointer as it went down. */
  aim (event?: MouseEvent) {
    // A click from the keyboard has no pointer before it (detail 0).
    const { entry, name } = (event?.detail && this.held) || this
    this.held = null
    return () => pressCardStop(entry, name, this.$store)
  }
}
</script>

<style lang="scss" scoped>
  // Red in every theme and state, never greyed: the one button that must always look pressable.
  .pstop-wrap {
    position: relative;
    z-index: 3;
    display: inline-flex;
    flex: none;
    gap: 6px;
    align-items: center;
  }

  .pstop__failed {
    padding: 4px 8px;
    border-radius: var(--m3d-radius-pill);
    background: var(--m3d-surface);
    color: var(--m3d-danger);
    font-size: 12px;
    font-weight: 700;
    white-space: nowrap;
  }

  .pstop__stopped { color: var(--m3d-success); }
  .pstop__unsaid { visibility: hidden; }

  .pstop {
    flex: none;
    touch-action: manipulation;
    min-width: 56px;
    height: 32px;
    padding: 0 12px;
    border-radius: var(--m3d-radius-pill);
    background: var(--m3d-estop, #e0241f);
    color: #fff;
    font-size: 12px;
    font-weight: 700;
    letter-spacing: 0.06em;
  }

  .pstop:focus-visible { outline: 3px solid var(--m3d-focus-ring); outline-offset: 2px; }

  @media (max-width: 599px) {
    .pstop { height: 44px; }
  }
</style>
