<template>
  <control-card
    title="Heaters"
    icon="thermometer"
    :locked="controlLock"
    note="Pick a material to heat both. The table is kept on the printer, so the panel, this page and the app agree."
    data-tid="control-heat"
  >
    <template #aside>
      <details class="heat__more">
        <summary
          class="cbtn"
          aria-label="Heat options"
        >
          More
        </summary>
        <div class="heat__menu">
          <button
            type="button"
            class="heat__edit"
            data-tid="heat-add-material"
            @click="addMaterial"
          >
            Add a material
          </button>
          <a
            class="heat__edit"
            :href="materialsLink"
            data-tid="heat-see-materials"
            @click.prevent="$router.push(materialsLink)"
          >See materials</a>
        </div>
      </details>
      <add-material-dialog
        v-if="adding"
        v-model="adding"
      />
    </template>

    <div
      class="heat__materials"
      :class="{ 'heat__materials--phone': phone }"
    >
      <button
        v-for="m in materials"
        :key="m.id"
        type="button"
        class="heat__material"
        :class="{ 'heat__material--on': material && material.id === m.id }"
        :disabled="!ready"
        :data-tid="`material-${m.name}`"
        @click="applyMaterial(m)"
      >
        <span class="heat__material-name">{{ m.name }}</span>
        <span class="heat__material-temps">{{ m.nozzle }}°<template v-if="m.bed !== null"> · {{ m.bed }}°</template></span>
      </button>
      <p
        v-if="!materials.length"
        class="heat__none"
      >
        No materials yet. Add them in Settings › Materials.
      </p>
    </div>
    <div
      class="heat__steppers"
    >
      <template v-for="h in steppers">
        <div
          :key="`${panelTarget}|${h.heater.name}`"
          class="heat__stepper"
        >
          <span class="heat__stepper-name">
            {{ h.label }}
            <span class="heat__reading">
              <b
                class="heat__now"
                data-tid="heat-now"
              >{{ h.reading.value }}</b>
              <heater-sparkline :series="h.heater.key || h.heater.name" />
            </span>
            <span class="crow__sub">{{ h.reading.state }}</span>
            <span class="crow__sub">power {{ Math.round((h.heater.power || 0) * 100) }}%</span>
          </span>
          <button
            type="button"
            class="heat__step"
            data-stop-or-cool
            :aria-label="`${h.label} cooler`"
            :disabled="!ready || !h.heater.target"
            @click="setHeater(h.heater, nextTarget(h, -1))"
          >
            <frame-icon
              name="minus"
              small
            />
          </button>
          <number-field
            :command-context="numberContext"
            :heater="h.heater.name"
            :row="'main-' + h.heater.name"
            :value="h.target"
            unit="°C"
            :label="`${h.label} target`"
            :disabled="!ready"
            @change="setHeater(h.heater, $event)"
          />
          <button
            type="button"
            class="heat__step"
            :aria-label="`${h.label} hotter`"
            :disabled="!ready"
            @click="setHeater(h.heater, nextTarget(h, 1))"
          >
            <frame-icon
              name="plus"
              small
            />
          </button>
        </div>
        <number-actions
          v-if="numberField && numberField.row === 'main-' + h.heater.name"
          :key="'actions-' + h.heater.name"
          :field="numberField"
        />
      </template>
      <number-actions
        v-if="numberField && !otherHeater(numberField.heater || '')"
        :field="numberField"
      />
    </div>
    <button
      type="button"
      class="cbtn cbtn--wide"
      data-cooling
      :disabled="!ready"
      @click="coolDown"
    >
      Cool down
    </button>

    <control-task-fold
      v-if="otherTemperatures.length"
      fold-key="heat.other"
      title="Other temperatures"
      :summary="`${otherTemperatures.length} sensors`"
    >
      <template v-for="sensor in otherTemperatures">
        <div
          :key="sensor.name"
          class="crow"
        >
          <span class="crow__name">{{ sensor.prettyName || sensor.name }}</span>
          <number-field
            v-if="otherHeater(sensor.name)"
            :key="panelTarget"
            :command-context="numberContext"
            :heater="sensor.name"
            :row="'other-' + (sensor.key || sensor.name)"
            :value="sensor.target"
            unit="°C"
            :label="`${sensor.prettyName || sensor.name} target`"
            :disabled="!ready"
            @change="setHeater(otherHeater(sensor.name), $event)"
          />
          <heater-sparkline :series="sensor.key || sensor.name" />
          <b class="crow__value heat__other-now">{{ otherReading(sensor) }}</b>
        </div>
        <number-actions
          v-if="numberField && numberField.row === 'other-' + (sensor.key || sensor.name)"
          :key="'actions-' + sensor.name"
          :field="numberField"
        />
      </template>
    </control-task-fold>
  </control-card>
</template>

<script lang="ts">
import { heaterText, liveHeater } from '@/services/heater'
import { Component, Mixins, Prop } from 'vue-property-decorator'
import ControlMixin, { BED_FLOOR, NOZZLE_FLOOR } from '@/mixins/control'
import { stepTarget } from '@/services/control/model'
import { activeSlug } from '@/services/printer-pages'
import { scopedPath } from '@/router/printerPagePaths'
import type { Heater, Sensor } from '@/store/printer/types'

import ControlTaskFold from './ControlTaskFold.vue'
import ControlCard from './ControlCard.vue'
import NumberField from './NumberField.vue'
import NumberActions from './NumberActions.vue'
import HeaterSparkline from './HeaterSparkline.vue'
const AddMaterialDialog = () => import('@/components/settings/presets/AddMaterialDialog.vue')

interface Stepper {
  heater: Heater;
  label: string;
  floor: number;
  reading: ReturnType<typeof heaterText>;
  target: number | null;
}

/**
 * Materials, nudges and exact targets share one panel at every width.
 */
@Component({ components: { ControlCard, NumberField, NumberActions, ControlTaskFold, AddMaterialDialog, HeaterSparkline } })
export default class ControlHeat extends Mixins(ControlMixin) {
  @Prop({ type: Boolean })
  readonly phone?: boolean

  adding = false

  addMaterial (event: Event) {
    (event.currentTarget as HTMLElement).closest('details')?.removeAttribute('open')
    this.adding = true
  }

  get ready (): boolean {
    return this.controlReady
  }

  get otherTemperatures (): Array<Sensor & Partial<Heater>> {
    return [...this.heaters.filter(h => h.name !== this.nozzle?.name && h.name !== this.bed?.name),
      ...((this.$store.getters['printer/getSensors'] as Sensor[]) ?? []),
      ...this.fans.filter(f => typeof f.temperature === 'number').map(f => ({ ...f, temperature: f.temperature ?? 0 }))]
  }

  otherHeater (name: string): Heater | null { return this.heaters.find(h => h.name === name) ?? null }

  get steppers (): Stepper[] {
    const list: Stepper[] = []
    const add = (heater: Heater, label: string, floor: number) => {
      const r = liveHeater(this.$store, heater.key || heater.name, heater)
      list.push({ heater, label, floor, reading: heaterText(this, r), target: r.target })
    }
    if (this.nozzle) add(this.nozzle, 'Nozzle', NOZZLE_FLOOR)
    if (this.bed) add(this.bed, 'Bed', BED_FLOOR)
    return list
  }

  nextTarget (s: Stepper, direction: 1 | -1): number {
    return stepTarget(Math.round(s.heater.target), direction, s.floor, s.heater.maxTemp ?? 300)
  }

  deg (t: number): string {
    return `${Math.round(t)}°`
  }

  otherReading (sensor: Sensor): string {
    const heater = this.otherHeater(sensor.name)
    if (heater) return heaterText(this, liveHeater(this.$store, heater.key || heater.name, heater)).text
    return Number.isFinite(sensor.temperature) ? `${sensor.temperature.toFixed(1)}°` : '—'
  }

  get materialsLink (): string {
    return `${scopedPath('/settings', activeSlug())}#presets-yours`
  }
}
</script>

<style lang="scss" scoped>
  .heat__more { position: relative; }
  .heat__more .heat__menu { display: flex; flex-direction: column; gap: 10px; position: absolute; right: 0; top: 100%; z-index: 10; min-width: 140px; padding: 12px; border: 1px solid var(--m3d-border); border-radius: 12px; background: var(--m3d-surface); }
  .heat__edit {
    color: var(--m3d-text-muted) !important;
    font-size: 13px;
    font-weight: 600;
    text-decoration: none;
  }

  .heat__materials {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(96px, 1fr));
    gap: 8px;
  }

  .heat__materials--phone {
    grid-template-columns: 1fr 1fr;
  }

  .heat__material {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
    padding: 12px 14px;
    border-radius: 14px;
    background: var(--m3d-surface-2);
    color: var(--m3d-text);
    text-align: left;

    &:disabled {
      opacity: 0.5;
      cursor: default;
    }

    &:hover:not(:disabled) {
      box-shadow: inset 0 0 0 1px var(--m3d-border-strong);
    }
  }

  .heat__material--on {
    background: var(--m3d-accent-soft);
    box-shadow: inset 0 0 0 1.5px var(--m3d-accent) !important;
  }

  .heat__material-name {
    font-size: 15px;
    font-weight: 700;
  }

  .heat__material-temps {
    color: var(--m3d-text-muted);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }

  .heat__none {
    grid-column: 1 / -1;
    margin: 0;
    color: var(--m3d-text-muted);
    font-size: 13px;
  }

  // In a narrow card the graph gives way, not the last button.
  .heat__steppers {
    container: tile / inline-size;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 8px;
  }

  .heat__stepper {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 60px;
    padding: 0 6px 0 12px;
    border-radius: 14px;
    background: var(--m3d-surface-2);
  }

  .heat__stepper-name {
    flex: 1 1 auto;
    min-width: 0;
    font-size: 14px;
    font-weight: 500;
    .crow__sub { display: block; font-size: 11px; }
  }

  .heat__reading { display: flex; align-items: center; gap: 8px; }
  .heat__reading .spark { flex: 0 1 64px; min-width: 0; }

  // Larger and bolder, in the normal text colour (Jack: "more pronounced, but don't colour them").
  .heat__now {
    color: var(--m3d-text);
    font-size: 20px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    line-height: 1.2;
  }

  .heat__other-now { color: var(--m3d-text); font-size: 15px; font-weight: 700; }

  .heat__stepper-value {
    min-width: 44px;
    font-size: 15px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    text-align: center;
  }

  .heat__step {
    display: inline-flex;
    align-items: center;
    flex: none;
    justify-content: center;
    width: 32px;
    height: 32px;
    border-radius: 10px;
    color: var(--m3d-text);

    &:hover:not(:disabled) {
      background: var(--m3d-hover);
    }

    &:disabled {
      opacity: 0.35;
      cursor: default;
    }
  }

  .heat__rows > .crow + .crow,
  .heat__extruder > .crow + .crow {
    border-top: 1px solid var(--m3d-border);
  }

  .heat__chips {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .heat__chip {
    height: 32px;
    padding: 0 12px;
    border-radius: 999px;
    background: var(--m3d-surface-2);
    color: var(--m3d-text);
    font-size: 13px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }

  .heat__chip--on {
    background: var(--m3d-accent-soft);
    color: var(--m3d-accent);
  }

  .heat__extruder {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding-top: 8px;
    border-top: 1px solid var(--m3d-border);
  }

  .heat__extruder-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;

    h3 {
      margin: 0;
      font-size: 17px;
      font-weight: 600;
    }

    span {
      color: var(--m3d-text-subtle);
      font-size: 12px;
    }
  }

  .heat__extrude-buttons {
    display: flex;
    gap: 8px;
    margin-top: 8px;
  }

  .heat__reason {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 4px 0 0;
    color: var(--m3d-text-subtle);
    font-size: 12px;
  }

  @supports (-webkit-touch-callout: none) {
    .heat__stepper ::v-deep .numfield input { width: 60px; }
  }
</style>
