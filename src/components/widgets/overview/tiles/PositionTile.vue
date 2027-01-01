<template>
  <tile-shell
    tile="position"
    title="Position"
    icon="expand"
    :class="['po', `po--${size}`]"
  >
    <template
      v-if="!printLocked"
      #head
    >
      <head-toolbar />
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
        :class="{ 'po__axis--off': !isHomed(a), 'po__axis--edit': editing.includes(a) }"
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
        <number-field
          v-else-if="editing.includes(a) && !printLocked"
          :command-context="numberContext"
          :axis="a"
          :value="position[i]"
          :decimals="i === 2 ? 2 : 1"
          :min="axisMin[i]"
          :max="axisMax[i]"
          :label="`${a} position`"
          :disabled="!controlReady || !known"
          @change="commit(a, i, $event)"
          @finish="finish(a)"
        />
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
          @click="startEdit(a)"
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
  </tile-shell>
</template>

<script lang="ts">
import { Component, Mixins, Watch } from 'vue-property-decorator'
import { OverviewTileMixin } from '@/mixins/overview'
import { MOVE_OFF_WHILE_PRINTING } from '@/services/control/hand-queue'
import { homeXYDisabledReason } from '@/services/control/home-readiness'
import TileShell from './TileShell.vue'
import NumberField from '@/components/control/NumberField.vue'
import HeadToolbar from '@/components/control/HeadToolbar.vue'

/**
 * Where the head is, live, and whether it is homed. The title bar has three
 * small icon buttons: Home XY, Home (all), Motors off. Press an axis to type a
 * number (it goes through moveTo: the same checks as the Trackpad); an axis
 * that is not homed says so. The endstops are not in a menu here any more.
 */
@Component({ components: { TileShell, HeadToolbar, NumberField } })
export default class PositionTile extends Mixins(OverviewTileMixin) {
  readonly axes = ['X', 'Y', 'Z']
  readonly offLine = MOVE_OFF_WHILE_PRINTING
  editing: string[] = []

  @Watch('toolhead.homed_axes')
  onHoming () { this.editing = this.editing.filter(a => this.isHomed(a)) }

  @Watch('printLocked')
  reset () { this.editing = [] }

  get known (): boolean {
    const p = this.toolhead.position
    return Array.isArray(p) && p.slice(0, 3).every(Number.isFinite)
  }

  shown (i: number): string { return this.known ? this.position[i].toFixed(i === 2 ? 2 : 1) : '—' }

  get canHome (): boolean { return this.controlReady && !this.busy }
  get canEdit (): boolean { return this.controlReady && !this.busy && this.known }
  get homeXYReason (): string { return homeXYDisabledReason(this.$store.state.printer.printer) }

  startEdit (axis: string) {
    if (this.canEdit && this.isHomed(axis)) this.editing.push(axis)
  }

  finish (axis: string) {
    this.editing = this.editing.filter(a => a !== axis)
  }

  commit (axis: string, i: number, value: number) {
    if (!this.known || Math.abs(value - this.position[i]) < 0.005) return
    const place = { [axis]: value }
    const reason = this.moveRefusal(place)
    if (reason) this.refuseMove(reason)
    else this.moveTo(place)
  }
}
</script>

<style lang="scss">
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
.po__axis:has(.number-pending) { box-shadow: inset 0 0 0 1.5px var(--m3d-warning); }
.po__input { width: 100%; min-width: 0; padding: 2px 4px; margin: 0 -4px; border-radius: 8px; background: var(--m3d-fill); color: var(--m3d-text); font-family: var(--m3d-font-mono); font-size: 18px; font-variant-numeric: tabular-nums; outline: none; }
.po__xyz .po__axis .po__input:focus-visible { outline: none; } /* KAN-9744: the axis box shows the one ring */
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

@supports (-webkit-touch-callout: none) {
  .po__xyz:has(.po__axis--edit) { grid-template-columns: repeat(auto-fit, minmax(min(100%, 88px), 1fr)); }
}
</style>
