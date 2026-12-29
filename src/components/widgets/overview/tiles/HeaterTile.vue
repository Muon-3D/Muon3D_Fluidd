<template>
  <tile-shell
    :tile="kind"
    :title="reconnecting ? 'Reconnecting toolhead…' : disconnected ? `${name} disconnected` : name"
    :icon="kind === 'bed' ? 'thermometer' : 'nozzle'"
    :state="disconnected ? '' : status.label"
    :tone="status.tone"
    :open="open"
    :locked="locked"
    :class="{ ht: true, [`ht--${size}`]: true, 'ht--disconnected': disconnected && !reconnecting, 'ht--heating': thermalState === 'heating', 'ht--cooling': thermalState === 'cooling', 'ht--hl': targetHighlighted }"
    @toggle="toggle"
    @click.native="onBodyClick"
  >
    <template #after>
      <div
        class="ht__body"
        data-tid="heater-body"
        @focusin="targetHighlighted = false"
      >
        <div class="ht__row">
          <span
            class="ot__value ht__now"
            data-tid="heater-value"
          >{{ valueText }}</span>
          <template v-if="heater && !disconnected">
            <span
              class="ht__arrow"
              aria-hidden="true"
              data-tid="heater-arrow"
            />
            <template v-for="context in [panelTarget]">
              <number-field
                :key="context"
                class="ht__target"
                :value="Math.round(heater.target)"
                unit="°"
                :label="`${name} target`"
                :min="0"
                :max="maxTemp"
                :disabled="!controlReady"
                @change="commitTarget(context, $event)"
              />
            </template>
          </template>
        </div>
        <span
          v-if="heater && !disconnected"
          class="ot__bar"
        ><i :style="{ width: `${Math.round(barFraction * 100)}%` }" /></span>
        <heater-sparkline
          v-if="size !== 'S' && heater && !disconnected"
          class="ht__spark"
          :series="seriesKey"
          fill
        />
        <span
          v-if="size === 'M' && heater && !disconnected"
          class="hp__presets ht__inline"
          role="group"
          :aria-label="`${name} presets`"
          data-tid="heater-inline-presets"
        >
          <button
            v-for="m in presetChoices"
            :key="m.name"
            type="button"
            class="hp__preset"
            :class="{ 'hp__preset--on': Math.round(heater.target) === m.temp }"
            :disabled="!controlReady"
            @click.stop="setHeater(heater, m.temp)"
          >
            {{ m.name }} {{ m.temp }}
          </button>
          <button
            type="button"
            class="hp__preset"
            :disabled="!controlReady"
            @click.stop="setHeater(heater, 0)"
          >
            Off
          </button>
        </span>
      </div>
    </template>

    <template #popover>
      <div
        :key="panelTarget"
        class="hp"
      >
        <div class="ot__rows hp__card">
          <div
            class="hp__presets"
            role="group"
            :aria-label="`${name} presets`"
          >
            <button
              v-for="m in presetChoices"
              :key="m.name"
              type="button"
              class="hp__preset"
              :class="{ 'hp__preset--on': heater && Math.round(heater.target) === m.temp }"
              :disabled="!controlReady"
              :data-preset="m.name"
              @click="setHeater(heater, m.temp)"
            >
              {{ m.name }} {{ m.temp }}
            </button>
            <button
              type="button"
              class="hp__preset"
              :class="{ 'hp__preset--on': heater && !heater.target }"
              :disabled="!controlReady"
              data-tid="heater-off"
              @click="setHeater(heater, 0)"
            >
              Off
            </button>
          </div>
          <button
            type="button"
            class="ot__row"
            :disabled="!controlReady"
            data-tid="cool-down"
            @click="coolDown"
          >
            <frame-icon
              name="snow"
              small
            />Cool down
          </button>
          <div class="ot__row">
            <frame-icon
              name="pulse"
              small
            />Show on graph
            <toggle-switch
              :value="onGraph"
              label="Show on graph"
              @input="toggleGraph"
            />
          </div>
          <template v-if="kind === 'hotend'">
            <button
              type="button"
              class="ot__row"
              :disabled="!controlReady || !canLoad"
              :title="loadWhy"
              data-tid="heater-load"
              @click="runFilament('load')"
            >
              <frame-icon
                name="download"
                small
              />Load filament
            </button>
            <button
              type="button"
              class="ot__row"
              :disabled="!controlReady || !canUnload"
              :title="unloadWhy"
              data-tid="heater-unload"
              @click="runFilament('unload')"
            >
              <frame-icon
                name="upload"
                small
              />Unload filament
            </button>
          </template>
          <router-link
            v-if="kind === 'bed' && meshSupported"
            class="ot__row"
            data-row="mesh"
            :to="pagePath('/tune')"
          >
            <frame-icon
              name="mesh"
              small
            />Bed mesh…
          </router-link>
          <router-link
            class="ot__row"
            data-row="presets"
            :to="`${pagePath('/settings')}#presets`"
          >
            <frame-icon
              name="list"
              small
            />Edit temperature presets…
          </router-link>
          <router-link
            class="ot__row"
            data-row="pid"
            :to="pagePath('/maintenance')"
          >
            <frame-icon
              name="settings"
              small
            />PID tune and limits…
          </router-link>
        </div>
      </div>
    </template>
  </tile-shell>
</template>

<script lang="ts">
import { Component, Mixins, Prop, Watch } from 'vue-property-decorator'
import { reconnectGrace } from '@/services/recovery/planned-restart'
import { OverviewTileMixin } from '@/mixins/overview'
import { heaterTile, type HeaterTile as HeaterReading } from '@/services/overview/model'
import FilamentActionsMixin from '@/mixins/filament-actions'
import type { Heater } from '@/store/printer/types'
import TileShell from './TileShell.vue'
import NumberField from '@/components/control/NumberField.vue'
import ToggleSwitch from '@/components/control/ToggleSwitch.vue'
import HeaterSparkline from '@/components/control/HeaterSparkline.vue'

type Kind = 'hotend' | 'bed'

/**
 * The hotend or the bed: its temperature and target as one live number and
 * a bar, and how close it is in words. Tapping it opens the full controls:
 * an exact target, the materials, show on graph, PID, and cool down.
 */
@Component({ components: { TileShell, NumberField, ToggleSwitch, HeaterSparkline } })
export default class HeaterTile extends Mixins(OverviewTileMixin, FilamentActionsMixin) {
  @Prop({ type: String, default: 'hotend' }) readonly kind!: Kind

  open = false
  /** Touch: the target is shown selected without focus, so no soft keyboard opens. */
  targetHighlighted = false

  @Watch('panelTarget')
  closeOnSwitch () { this.open = false }

  get name (): string { return this.kind === 'bed' ? 'Bed' : 'Hotend' }
  get heater (): Heater | null { return this.kind === 'bed' ? this.bed : this.nozzle }
  get seriesKey (): string { return this.kind === 'bed' ? 'heater_bed' : 'extruder' }

  /** The printer says the part is not there at all. */
  get disconnected (): boolean {
    const printer = this.$store.state.printer.printer
    return this.kind === 'bed' ? !!printer?.bed_removal_detector?.bedRemoved : !!printer?.['mcu toolhead']?.non_critical_disconnected
  }

  get reconnecting (): boolean {
    return this.kind === 'hotend' && this.disconnected && !this.printLocked &&
      (this.$store.state.printer.printer.webhooks?.state === 'startup' || reconnectGrace.active)
  }

  get locked (): boolean { return !this.heater || this.disconnected }
  get maxTemp (): number { return this.heater?.maxTemp || 300 }
  get reading (): HeaterReading | null { return this.heater ? heaterTile(this.heater.temperature, this.heater.target, undefined, this.$store.state.printer.printer.print_stats?.state === 'printing') : null }

  get status (): { label: string, tone: string } {
    const r = this.reading
    if (r?.status === 'unknown') return { label: 'No reading', tone: 'off' }
    if (!r) return { label: '', tone: 'off' }
    if (r.status === 'at temperature') return { label: 'At temperature', tone: 'ok' }
    if (r.status === 'off') return { label: 'Off', tone: 'off' }
    return { label: r.status === 'heating' ? 'Heating' : 'Cooling', tone: 'warm' }
  }

  get valueText (): string {
    return this.heater && Number.isFinite(this.heater.temperature) && !this.disconnected ? `${this.heater.temperature.toFixed(1)}°` : '—'
  }

  /** 'heating' or 'cooling' only outside the deadband (HEATER_DEADBAND_C), so sensor noise never flickers the colour. */
  get thermalState (): 'heating' | 'cooling' | '' {
    if (this.disconnected || !this.reading) return ''
    return this.reading.status === 'heating' || this.reading.status === 'cooling' ? this.reading.status : ''
  }

  get barFraction (): number { return this.reading?.progress ?? 0 }

  /** The materials that say a temperature for this heater. */
  get presetChoices (): Array<{ name: string, temp: number }> {
    return this.materialChoices
      .map(m => ({ name: m.name, temp: this.kind === 'bed' ? m.bed : m.nozzle }))
      .filter((m): m is { name: string, temp: number } => typeof m.temp === 'number' && m.temp > 0 && m.temp <= this.maxTemp)
      .slice(0, 6)
  }

  get meshSupported (): boolean { return !!this.$store.getters['mesh/getSupportsBedMesh'] }

  get onGraph (): boolean {
    const saved = (this.$store.getters['charts/getSelectedLegends'] ?? {})[this.seriesKey]
    return typeof saved === 'boolean' ? saved : true
  }

  toggleGraph () {
    const selected = (this.$store.getters['charts/getSelectedLegends'] ?? {}) as Record<string, boolean>
    this.$store.dispatch('charts/saveSelectedLegends', { ...selected, [this.seriesKey]: !this.onGraph })
  }

  /** A press anywhere on the card, padding and bottom bar included (not on a control or the target box) opens the popup and puts the cursor in the target box (KAN-9460). */
  onBodyClick (event: MouseEvent) {
    if ((event.target as HTMLElement).closest('button, input, a, label, .ot__pop, .ht__target')) return
    if (this.locked) return
    if (!this.open) this.open = true
    else if (this.shouldAutofocusTarget()) this.$nextTick(() => this.focusInline())
  }

  focusInline () {
    const input = this.$el.querySelector<HTMLInputElement>('.ht__target input')
    if (!input) return
    input.focus()
    input.select()
  }

  toggle () { if (!this.locked) this.open = !this.open }

  commitTarget (context: string, value: number) {
    if (context === this.panelTarget && !this.disconnected) this.setHeater(this.heater, value)
  }

  get canLoad (): boolean { return 'command' in this.loadPlan }
  get canUnload (): boolean { return 'command' in this.unloadPlan }

  get loadWhy (): string { return this.canLoad ? '' : 'Not available now: the printer is busy, or this needs the nozzle to heat first.' }
  get unloadWhy (): string { return this.canUnload ? '' : 'Not available now: the printer is busy, or this needs the nozzle to heat first.' }

  async runFilament (which: 'load' | 'unload') {
    this.open = false
    await this.runFilamentPlan(which)
  }

  /**
   * Desktop: the target is focused and selected on open (Jack: ready to type
   * over). Touch (cos, Q19): selected but not focused until tapped, so no soft
   * keyboard covers the popup. One line to flip if focus is wanted everywhere.
   */
  shouldAutofocusTarget (): boolean {
    return !(typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)')?.matches)
  }

  @Watch('open')
  focusTarget (open: boolean) {
    this.targetHighlighted = false
    if (!open) return
    this.$nextTick(() => {
      const input = this.$el.querySelector<HTMLInputElement>('.ht__target input')
      if (!input) return
      if (this.shouldAutofocusTarget()) {
        input.focus()
        input.select()
      } else {
        this.targetHighlighted = true
      }
      const pop = this.$el.querySelector<HTMLElement>('.ot__pop')
      pop?.scrollIntoView?.({ block: 'nearest' })
    })
  }
}
</script>

<style lang="scss">
.ht .ot__state { margin-right: 0; }
.ht--S .ot__state { display: none; }
.ht:has(.ot__door:disabled) { cursor: default; }
.ht .ot__value { color: var(--m3d-text); font-weight: 700; }
.ht .ot__bar { box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--m3d-text-muted) 45%, transparent); background: color-mix(in srgb, var(--m3d-text-muted) 22%, transparent); } /* KAN-9746: an empty track stays visible at 0 */
.ht__spark { display: block; margin-top: 6px; }
@media (max-width: 599px) { .ht .ot__state { display: none; } }
.ht--disconnected { outline: 1px solid var(--m3d-danger); outline-offset: -1px; }
/* KAN-9460: one row in the tile, current -> [target box]; orange while heating, soft blue while cooling (outside the deadband). */
/* Heating is --m3d-heat, cooling --m3d-cool (heater tokens, KAN-9745). */
.ht { --ht-hot: var(--m3d-heat); --ht-cool: var(--m3d-cool); --ht-soft: transparent; --ht-c: var(--m3d-text-muted); cursor: pointer; }
.ht--heating { --ht-c: var(--ht-hot); --ht-soft: var(--m3d-heat-soft); }
.ht--cooling { --ht-c: var(--ht-cool); --ht-soft: var(--m3d-cool-soft); }
.ht__body { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.ht__row { display: flex; align-items: center; gap: 10px; min-width: 0; }
.ht__now { flex: 0 0 auto; }
.ht--heating .ht__now, .ht--cooling .ht__now { color: var(--ht-c); }
.ht .ht__target { flex: 1 1 0; min-width: 44px; max-width: 100%; padding: 0 8px; }
.ht .ht__target input { flex: 1 1 auto; width: 100%; min-width: 0; }
.ht--hl .ht__target input { background: var(--m3d-accent-soft, rgba(125, 211, 200, 0.28)); border-radius: 6px; }
.ht__arrow { flex: 0 1 auto; width: 34px; min-width: 12px; height: 14px; clip-path: polygon(0 33%, 68% 33%, 68% 6%, 100% 50%, 68% 94%, 68% 67%, 0 67%); background: color-mix(in srgb, var(--m3d-text-muted) 30%, transparent); }
.ht--heating .ht__arrow, .ht--cooling .ht__arrow {
  background:
    linear-gradient(135deg, var(--ht-c) 25%, transparent 25% 50%, var(--ht-c) 50% 75%, transparent 75%) 0 0 / 14px 14px,
    var(--ht-soft);
  animation: ht-stripes 0.9s linear infinite;
}
/* KAN-9747: stripes travel left to right, heating and cooling alike. */
@keyframes ht-stripes { from { background-position: 0 0, 0 0; } to { background-position: 14px 0, 0 0; } }
@media (prefers-reduced-motion: reduce) { .ht--heating .ht__arrow, .ht--cooling .ht__arrow { animation: none; } }
.ht__inline { margin-top: 8px; }
.hp__presets { display: flex; flex-wrap: wrap; gap: 6px; padding: 4px; border-radius: 16px; background: var(--m3d-surface-2); }
.hp__preset { flex: 1 1 auto; min-height: 32px; padding: 0 10px; border-radius: 12px; color: var(--m3d-text-muted); font-size: 13px; font-weight: 600; white-space: nowrap; cursor: pointer; }
.hp__preset:disabled { opacity: 0.45; cursor: default; }
.hp__preset--on { background: var(--m3d-accent); color: var(--m3d-on-accent, #00201e); }
/* KAN-9252: the popup over the tile is no bigger than the tile (current and target, the presets), and the options sit in their own card under it. On a phone it is anchored to the tile and scrolls with the page. */
.ht .ot__pop { scroll-margin-bottom: 96px; width: 100%; max-width: 100%; padding: 0; gap: 8px; box-sizing: border-box; background: none; box-shadow: none; border-radius: 0; }
.hp { display: flex; flex-direction: column; gap: 8px; }
.hp__card { display: flex; flex-direction: column; gap: 8px; padding: 10px 12px; border-radius: 22px; background: var(--m3d-surface); box-shadow: var(--m3d-shadow-float), inset 0 0 0 1px var(--m3d-border-strong); }
.ot__rows.hp__card { gap: 0; padding: 6px; }
@media (max-width: 599px) {
  .ht .ot__pop { position: absolute; top: calc(100% + 8px); right: 0; bottom: auto; left: 0; width: auto; max-height: none; overflow: visible; z-index: 8; }
}
</style>
