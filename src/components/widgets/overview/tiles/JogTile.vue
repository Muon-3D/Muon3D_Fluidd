<template>
  <tile-shell
    tile="jog"
    title="Jog"
    icon="control"
    :state="pill"
    :tone="pillTone"
    :class="['jg', `jg--${size}`]"
  >
    <template
      v-if="!printLocked"
      #head
    >
      <head-toolbar />
    </template>
    <p
      v-if="printLocked"
      class="jg__off"
      data-tid="jog-printing"
    >
      {{ offLine }}
    </p>
    <div
      v-else
      class="jg__body"
      data-tid="jog-body"
    >
      <div
        class="jg__pad"
        role="group"
        aria-label="Move the head"
      >
        <button
          v-command-press
          type="button"
          class="jg__b jg__n"
          aria-label="Head back"
          data-jog="y+"
          :data-tid="'jog-n'"
          :aria-busy="moveInFlight ? 'true' : undefined"
          :disabled="!canMoveXY"
          @click="moveBy('Y', Y_BACK * step, pressFor($event))"
        >
          <frame-icon name="chevronUp" />
        </button>
        <button
          v-command-press
          type="button"
          class="jg__b jg__w"
          aria-label="Head left"
          data-jog="x-"
          :data-tid="'jog-w'"
          :aria-busy="moveInFlight ? 'true' : undefined"
          :disabled="!canMoveXY"
          @click="moveBy('X', -X_RIGHT * step, pressFor($event))"
        >
          <frame-icon name="chevronLeft" />
        </button>
        <span
          class="jg__b jg__c"
          aria-hidden="true"
          data-jog="centre"
        />
        <button
          v-command-press
          type="button"
          class="jg__b jg__e"
          aria-label="Head right"
          data-jog="x+"
          :data-tid="'jog-e'"
          :aria-busy="moveInFlight ? 'true' : undefined"
          :disabled="!canMoveXY"
          @click="moveBy('X', X_RIGHT * step, pressFor($event))"
        >
          <frame-icon name="chevronRight" />
        </button>
        <button
          v-command-press
          type="button"
          class="jg__b jg__s"
          aria-label="Head forward"
          data-jog="y-"
          :data-tid="'jog-s'"
          :aria-busy="moveInFlight ? 'true' : undefined"
          :disabled="!canMoveXY"
          @click="moveBy('Y', -Y_BACK * step, pressFor($event))"
        >
          <frame-icon name="chevronDown" />
        </button>
      </div>
      <div
        class="jg__z"
        role="group"
        aria-label="Move the plate"
        data-tid="jog-z"
      >
        <button
          v-command-press
          type="button"
          class="jg__zb"
          :aria-label="zKeys.up.label"
          :title="zKeys.up.title"
          data-jog="z+"
          :data-tid="'jog-z-up'"
          :aria-busy="moveInFlight ? 'true' : undefined"
          :disabled="!canMoveZ"
          @click="moveBy('Z', step, pressFor($event))"
        >
          <frame-icon name="arrowUp" />
          <span>{{ zKeys.up.text }}</span>
        </button>
        <button
          v-command-press
          type="button"
          class="jg__zb"
          :aria-label="zKeys.down.label"
          :title="zKeys.down.title"
          data-jog="z-"
          :data-tid="'jog-z-down'"
          :aria-busy="moveInFlight ? 'true' : undefined"
          :disabled="!canMoveZ"
          @click="moveBy('Z', -step, pressFor($event))"
        >
          <frame-icon name="arrowDown" />
          <span>{{ zKeys.down.text }}</span>
        </button>
      </div>
    </div>
    <seg-picker
      v-if="!printLocked"
      class="jg__step"
      :options="steps"
      :value="step"
      label="Step"
      accent
      fill
      :disabled="!controlReady"
      data-tid="jog-step"
      @input="step = $event"
    />
    <button
      v-if="screwsCommand && !printLocked && size !== 'S'"
      type="button"
      class="jg__link"
      :disabled="!controlReady || busy"
      data-tid="jog-screws"
      @click="adjustScrews"
    >
      Bed screws and tilt…
    </button>
    <p
      v-if="!printLocked && moveHeld"
      class="jg__note"
      role="status"
      data-tid="jog-held"
    >
      Waiting for the last move to land. Your latest press goes next.
    </p>
    <p
      v-else-if="!printLocked && moveNotice"
      class="jg__note jg__note--klipper"
      role="status"
      data-tid="jog-notice"
    >
      {{ moveNotice }}
    </p>
    <span
      v-if="lock && !printLocked"
      class="jg__sr"
      data-tid="jog-lock"
    >{{ lock }}</span>
  </tile-shell>
</template>

<script lang="ts">
import { Component, Mixins } from 'vue-property-decorator'
import OverviewMixin from '@/mixins/overview'
import { X_RIGHT, Y_BACK } from '@/services/machine/orientation'
import { zKeyWords } from '@/services/control/z-keys'
import { MOVE_OFF_WHILE_PRINTING } from '@/services/control/hand-queue'
import { plateCheckNeeded } from '@/services/jobs/plate'
import { CHANGED, explain } from '@/services/control/movement'
import TileShell from './TileShell.vue'
import HeadToolbar from '@/components/control/HeadToolbar.vue'
import SegPicker, { type SegOption } from '@/components/control/SegPicker.vue'

/** The steps a jog takes, mm. */
export const JOG_STEPS = [0.1, 1, 10, 100]

/**
 * Jog, Jack's pick B (KAN-2119): the cross pad, Plate up and Plate down as
 * labelled keys beside it, and one row of steps under both. Every size draws
 * all three (S tighter, L roomier), and the pad and keys stretch to fill the
 * tile, so nothing is left blank at the bottom. Homing, and Motors off, are the three title-bar
 * icons (the shared HeadToolbar, as on Position and the Trackpad). Every move is ControlMixin's moveBy, so it is refused while
 * printing, before homing, or when the printer is not ready; the pill says
 * "Printing" only for a real print (KAN-2120).
 */
@Component({ components: { TileShell, SegPicker, HeadToolbar } })
export default class JogTile extends Mixins(OverviewMixin) {
  readonly Y_BACK = Y_BACK
  /** Right on the pad is the right of the machine, as the trackpad draws it (M1_VIEW). */
  readonly X_RIGHT = X_RIGHT
  step = 1
  readonly offLine = MOVE_OFF_WHILE_PRINTING

  get steps (): SegOption[] {
    return JOG_STEPS.map(v => ({ value: v, label: this.size === 'S' ? String(v) : `${v} mm` }))
  }

  get canMoveXY (): boolean { return this.controlReady && !this.busy && this.isHomed('XY') }
  get canMoveZ (): boolean { return this.controlReady && !this.busy && this.isHomed('Z') }

  /** Plate up / Plate down on a Muon printer (it prints upside down); Z+ and Z− on others. */
  get zKeys () { return zKeyWords(this.muonPrinter !== false) }

  get lock (): string {
    if (!this.controlReady) return this.controlLock
    if (this.busy) return this.moveLockReason
    if (!this.isHomed('XY')) return 'Home first (Home XY in the title bar) to move the head.'
    if (!this.isHomed('Z')) return 'Home all in the title bar to move the plate.'
    return ''
  }

  get pill (): string {
    if (!this.controlReady) return ''
    if (this.printLocked) return 'Printing'
    if (this.busy) return 'Busy'
    return ''
  }

  get pillTone (): string {
    return this.printLocked || this.busy ? 'run' : 'warm'
  }

  get commands (): Record<string, unknown> {
    return (this.$store.getters['printer/getAvailableCommands'] as Record<string, unknown>) ?? {}
  }

  get screwsCommand (): string | null {
    return ['BED_SCREWS_ADJUST', 'SCREWS_TILT_CALCULATE'].find(c => c in this.commands) ?? null
  }

  /** The head goes down to the plate at each screw: the plate check first, as for a print. */
  async adjustScrews () {
    const command = this.screwsCommand
    if (!command || !this.controlReady || this.busy) return
    const target = this.panelTarget
    const ok = await this.$confirm('The nozzle goes to each bed screw, right above the plate.', { title: 'Bed screws and tilt', buttonTrueText: 'Start', plateCheck: plateCheckNeeded(this.$store.state.history?.jobs) })
    if (!ok) return
    const current = () => target === this.panelTarget && this.controlReady && !this.busy && this.screwsCommand === command
    if (!current()) return explain(this, this.controlLock || this.moveLockReason || CHANGED)
    await this.sendTypedGcode(command, { current, label: 'Bed screws and tilt' })
  }
}
</script>

<style lang="scss">
/* KAN-2119, Jack's pick B: the cross pad, labelled Plate up / Plate down beside it, one step row under both. The body grows to fill the tile. */
.jg { gap: 10px; }
.jg > .ot__door { flex: 1 1 auto; gap: 10px; }
.jg__off, .jg__note { margin: 0; color: var(--m3d-text-muted); font-size: 13px; }
.jg__note--klipper { color: var(--m3d-warning); }
.jg__b[aria-busy='true'], .jg__zb[aria-busy='true'] { cursor: progress; opacity: 0.6; }
.jg__body { display: flex; flex: 1 1 auto; gap: 12px; min-height: 0; }
.jg__pad { display: grid; flex: 1 1 0; grid-template-columns: repeat(3, minmax(0, 1fr)); grid-template-rows: repeat(3, minmax(40px, 1fr)); gap: 8px; min-width: 0; }
.jg__b { display: inline-flex; align-items: center; justify-content: center; min-width: 0; border-radius: 14px; background: var(--m3d-surface-2); cursor: pointer; }
.jg__b .frame-icon { color: var(--m3d-text); }
.jg__b:hover:not(:disabled) { filter: brightness(1.15); }
.jg__b:disabled { opacity: 0.4; cursor: default; }
.jg__n { grid-area: 1 / 2; } .jg__w { grid-area: 2 / 1; } .jg__e { grid-area: 2 / 3; } .jg__s { grid-area: 3 / 2; }
.jg__c { grid-area: 2 / 2; opacity: 0.45; cursor: default; }
.jg__z { display: flex; flex: 0 0 34%; flex-direction: column; gap: 8px; min-width: 0; }
.jg__zb { display: flex; flex: 1 1 0; flex-direction: column; align-items: center; justify-content: center; gap: 6px; min-width: 0; min-height: 52px; padding: 6px; border-radius: 14px; background: var(--m3d-surface-2); color: var(--m3d-text); font-size: 13px; font-weight: 600; line-height: 1.15; text-align: center; cursor: pointer; }
.jg__zb .frame-icon { width: 20px; height: 20px; color: var(--m3d-text-muted); }
.jg__zb:hover:not(:disabled) { filter: brightness(1.15); }
.jg__zb:disabled { opacity: 0.4; cursor: default; }
.jg .jg__step.seg { flex: 0 0 auto; gap: 6px; padding: 0; background: transparent; }
.jg .jg__step.seg button { height: 40px; border-radius: 12px; background: var(--m3d-surface-2); }
.jg .jg__step.seg button.on { background: var(--m3d-accent); color: var(--m3d-on-accent, #00201e); }
/* S: tighter keys, the icon over a short word. */
.jg--S .jg__body { gap: 8px; }
.jg--S .jg__pad { gap: 6px; grid-template-rows: repeat(3, minmax(34px, 1fr)); }
.jg--S .jg__zb { gap: 2px; min-height: 44px; font-size: 11.5px; }
.jg--S .jg__step.seg button { height: 34px; font-size: 12px; }
/* L, the wide variant: pad, Plate keys and the steps side by side (the steps as a column), so the width is used, not stretched into slabs. */
.jg--L > .ot__door { display: grid; grid-template-columns: minmax(0, 1fr) minmax(120px, 0.32fr); grid-template-rows: auto minmax(0, 1fr); column-gap: 14px; }
.jg--L > .ot__door > .ot__head { grid-column: 1 / -1; }
.jg--L .jg__body { gap: 14px; }
.jg--L .jg__z { flex-basis: 40%; }
.jg--L .jg__zb { font-size: 14px; }
.jg.jg--L .jg__step.seg { flex-direction: column; align-self: stretch; }
.jg.jg--L .jg__step.seg button { flex: 1 1 0; height: auto; min-height: 36px; }
.jg__link { align-self: flex-start; padding: 0; background: none; border: 0; color: var(--m3d-accent); font: inherit; font-size: 13px; cursor: pointer; }
.jg__link:disabled { opacity: 0.45; cursor: default; }
.jg__sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
@media (max-width: 599px) {
  .jg__pad { grid-template-rows: repeat(3, minmax(48px, 1fr)); }
  .jg__z { flex-basis: 38%; }
}
</style>
