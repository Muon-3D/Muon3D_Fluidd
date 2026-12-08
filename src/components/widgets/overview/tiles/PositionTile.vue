<template>
  <tile-shell
    tile="position"
    title="Position"
    icon="expand"
    :state="homedText"
    :tone="homed ? 'ok' : 'warm'"
    :class="['po', `po--${size}`]"
  >
    <template
      v-if="!printLocked"
      #head
    >
      <span
        class="po__tools"
        data-tid="position-title-actions"
      >
        <button
          type="button"
          class="po__tb po__tb--xy"
          :disabled="!canHome || !!homeXYReason"
          aria-label="Home XY"
          :title="homeXYReason || 'Home XY'"
          data-tid="home-xy"
          @click="home('XY')"
        >
          <v-progress-circular
            v-if="homing('XY')"
            indeterminate
            size="12"
            width="2"
          />
          <template v-else>
            <span
              class="po__xy"
              aria-hidden="true"
            >XY</span>
            <frame-icon
              name="home"
              small
            />
          </template>
        </button>
        <button
          type="button"
          class="po__tb"
          :disabled="!canHome"
          aria-label="Home all"
          title="Home all"
          data-tid="home-all"
          @click="home()"
        >
          <v-progress-circular
            v-if="homing()"
            indeterminate
            size="12"
            width="2"
          />
          <frame-icon
            v-else
            name="home"
            small
          />
        </button>
        <button
          type="button"
          class="po__tb"
          :disabled="!canHome"
          aria-label="Motors off"
          title="Turn the motors off (M84)"
          data-tid="motors-off"
          @click="motorsOff"
        >
          <frame-icon
            name="motorsOff"
            small
          />
        </button>
      </span>
    </template>
    <span
      v-if="!printLocked && homeXYReason"
      class="po__reason"
      data-tid="home-xy-reason"
    >{{ homeXYReason }}</span>
    <span class="po__xyz">
      <span
        v-for="(a, i) in axes"
        :key="a"
        class="po__axis"
        :class="{ 'po__axis--off': !isHomed(a), 'po__axis--edit': editing === a }"
        data-tid="axis"
      >
        <span class="po__top">
          <span class="po__k">{{ a }}</span>
        </span>
        <span
          v-if="!isHomed(a)"
          class="po__nohome"
          data-tid="axis-not-homed"
        >not homed</span>
        <input
          v-else-if="editing === a"
          :ref="`edit-${a}`"
          v-model="draft"
          class="po__input"
          type="text"
          inputmode="decimal"
          :aria-label="`${a} position`"
          :aria-invalid="invalid ? 'true' : undefined"
          :data-tid="`axis-input-${a.toLowerCase()}`"
          @keydown.enter.prevent="commit(i)"
          @keydown.esc.prevent="cancel"
          @blur="commit(i)"
        >
        <span
          v-else-if="printLocked"
          class="po__val"
          :data-tid="`axis-read-${a.toLowerCase()}`"
        >
          <b>{{ shown(i) }}</b><small>mm</small>
        </span>
        <button
          v-else
          type="button"
          class="po__val"
          :disabled="!canEdit"
          :aria-label="`${a} ${shown(i)} millimetres. Press to type a new position`"
          :title="canEdit ? `Type where ${a} should go` : 'Not while the printer is busy'"
          :data-tid="`axis-edit-${a.toLowerCase()}`"
          @click="startEdit(a, i)"
        >
          <b>{{ shown(i) }}</b><small>mm</small>
        </button>
      </span>
    </span>
    <span
      v-if="printLocked"
      class="po__off"
      data-tid="position-printing"
    >{{ offLine }}</span>
    <span
      v-else-if="moveNotice"
      class="po__err"
      role="status"
      data-tid="position-notice"
    >{{ moveNotice }}</span>
    <span
      v-if="invalid"
      class="po__err"
      role="status"
    >{{ editing }} goes from {{ axisMin[editIndex] }} to {{ axisMax[editIndex] }}</span>
  </tile-shell>
</template>

<script lang="ts">
import { Component, Mixins, Watch } from 'vue-property-decorator'
import OverviewMixin from '@/mixins/overview'
import { MOVE_OFF_WHILE_PRINTING } from '@/services/control/hand-queue'
import { homeXYDisabledReason } from '@/services/control/home-readiness'
import TileShell from './TileShell.vue'

/**
 * Where the head is, live, and whether it is homed. The title bar has three
 * small icon buttons: Home XY, Home (all), Motors off. Press an axis to type a
 * number (it goes through moveTo: the same checks as the Trackpad); an axis
 * that is not homed says so. The endstops are not in a menu here any more.
 */
@Component({ components: { TileShell } })
export default class PositionTile extends Mixins(OverviewMixin) {
  readonly axes = ['X', 'Y', 'Z']
  readonly offLine = MOVE_OFF_WHILE_PRINTING
  editing = ''
  editIndex = 0
  draft = ''
  invalid = false

  @Watch('panelTarget')
  reset () { this.cancel() }

  get known (): boolean {
    const p = this.toolhead.position
    return Array.isArray(p) && p.slice(0, 3).every(Number.isFinite)
  }

  get homed (): boolean { return this.known && this.isHomed('XYZ') }

  get homedText (): string {
    if (this.homed) return 'Homed'
    return this.homedAxes ? `Homed ${this.homedAxes.split('').join(' ')}` : 'Not homed'
  }

  shown (i: number): string { return this.known ? this.position[i].toFixed(i === 2 ? 2 : 1) : '—' }

  get canHome (): boolean { return this.controlReady && !this.busy }
  get canEdit (): boolean { return this.controlReady && !this.busy && this.known }
  get homeXYReason (): string { return homeXYDisabledReason(this.$store.state.printer.printer) }

  startEdit (axis: string, i: number) {
    if (!this.canEdit) return
    this.editing = axis
    this.editIndex = i
    this.draft = this.position[i].toFixed(i === 2 ? 2 : 1)
    this.invalid = false
    this.$nextTick(() => {
      const el = (this.$refs[`edit-${axis}`] as HTMLInputElement[] | undefined)?.[0]
      el?.focus()
      el?.select()
    })
  }

  cancel () { this.editing = ''; this.invalid = false }

  commit (i: number) {
    if (!this.editing) return
    const axis = this.editing
    const value = Number(this.draft.replace(',', '.'))
    if (this.draft.trim() === '' || !Number.isFinite(value) || value < this.axisMin[i] || value > this.axisMax[i]) {
      this.invalid = true
      return
    }
    this.cancel()
    if (Math.abs(value - this.position[i]) >= 0.005) this.moveTo(axis === 'X' ? { X: value } : axis === 'Y' ? { Y: value } : { Z: value })
  }
}
</script>

<style lang="scss">
.po__tools { display: inline-flex; align-items: center; gap: 4px; }
/* I-870: with three title-bar buttons, a narrow tile keeps the homed state as a coloured dot (the text stays for screen readers) so the title never clips. */
@container tile (max-width: 400px) { .po .ot__state { font-size: 0; width: 10px; height: 10px; padding: 0; flex: none; } }
.po__tb { display: inline-flex; align-items: center; justify-content: center; gap: 3px; min-width: 26px; height: 26px; padding: 0 4px; border-radius: 9px; background: var(--m3d-fill); color: var(--m3d-text-muted); cursor: pointer; }
.po__tb:hover:not(:disabled) { color: var(--m3d-text); filter: brightness(1.15); }
.po__tb:disabled { opacity: 0.45; cursor: default; }
.po__tb:focus-visible { outline: 2px solid var(--m3d-focus-ring, var(--m3d-accent)); outline-offset: 2px; }
.po__xy { font-size: 11px; font-weight: 700; letter-spacing: 0.04em; }
.po__xyz { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.po__axis { display: flex; flex-direction: column; justify-content: space-between; gap: 2px; min-width: 0; min-height: 52px; padding: 6px 8px 6px 10px; border-radius: 14px; background: var(--m3d-surface-2); }
.po__top { display: flex; align-items: center; justify-content: space-between; min-height: 24px; }
.po__k { color: var(--m3d-accent); font-size: 12px; font-weight: 700; letter-spacing: 0.08em; }
.po__val { display: inline-flex; align-items: baseline; gap: 3px; margin: 0 -4px; padding: 2px 4px; border-radius: 8px; color: inherit; font: inherit; text-align: left; cursor: text; }
.po__val:hover:not(:disabled) { background: var(--m3d-fill); }
.po__val:focus-visible { outline: 2px solid var(--m3d-focus-ring, var(--m3d-accent)); outline-offset: 1px; }
.po__val:disabled { cursor: default; }
.po__val b { font-family: var(--m3d-font-mono); font-size: 18px; font-weight: 500; font-variant-numeric: tabular-nums; }
.po__val small { color: var(--m3d-text-subtle); font-size: 11px; }
.po__axis--edit { box-shadow: inset 0 0 0 1.5px var(--m3d-accent); }
.po__input { width: 100%; min-width: 0; padding: 2px 4px; margin: 0 -4px; border-radius: 8px; background: var(--m3d-fill); color: var(--m3d-text); font-family: var(--m3d-font-mono); font-size: 18px; font-variant-numeric: tabular-nums; outline: none; }
.po__nohome { color: var(--m3d-warning); font-size: 12px; font-weight: 600; white-space: nowrap; }
.po--S .po__val small { display: none; }
.po--S .po__val b, .po--S .po__input { font-size: 16px; }
.po__err { color: var(--m3d-danger); font-size: 12px; font-weight: 600; }
.po__off, .po__reason { color: var(--m3d-text-muted); font-size: 12px; }

@container tile (max-width: 260px) {
  .po__nohome { white-space: normal; line-height: 1.15; }
}
@container tile (max-width: 230px) {
  .po__xyz { gap: 4px; }
  .po__axis { min-height: 48px; padding: 5px 4px; border-radius: 12px; }
  .po__top { min-height: 22px; }
  .po__k { font-size: 11px; }
  .po__val { margin: 0 -2px; padding: 2px; max-width: calc(100% + 4px); }
  .po .po__val b, .po .po__input { font-size: 12px; }
  .po__input { margin: 0 -2px; padding: 2px; width: calc(100% + 4px); }
  .po__nohome { font-size: 10.5px; }
}
</style>
