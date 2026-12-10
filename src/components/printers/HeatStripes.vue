<template>
  <div
    class="heat"
    :class="{ 'heat--cold': !hasHeat }"
    :title="title"
    data-tid="heat-stripes"
  >
    <span class="heat__track">
      <span
        v-if="nozzleHeat > 0"
        class="heat__fill"
        data-tid="heat-nozzle-fill"
        :style="{ '--t': nozzleHeat.toFixed(3) }"
      />
    </span>
    <span class="heat__track">
      <span
        v-if="plateHeat > 0"
        class="heat__fill"
        data-tid="heat-plate-fill"
        :style="{ '--t': plateHeat.toFixed(3) }"
      />
    </span>
    <!-- Hidden until the card is hovered or focused (the parent card reveals it with :deep), but always in the DOM for screen readers. -->
    <div
      class="heat__temps"
      data-tid="heat-readout"
    >
      <span>Nozzle {{ nozzleText }}</span>
      <span>Plate {{ plateText }}</span>
    </div>
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import { heatFraction, NOZZLE_HEAT_MAX, PLATE_HEAT_MAX } from '@/services/printers-page/grid'

/** The nozzle-over-plate heater stripes shared by the printer cards; a null reading is an empty track and a dash. */
@Component
export default class HeatStripes extends Vue {
  @Prop({ type: Number, default: null }) readonly nozzle!: number | null
  @Prop({ type: Number, default: null }) readonly plate!: number | null

  get nozzleHeat (): number {
    return heatFraction(this.nozzle, NOZZLE_HEAT_MAX)
  }

  get plateHeat (): number {
    return heatFraction(this.plate, PLATE_HEAT_MAX)
  }

  get hasHeat (): boolean {
    return this.nozzleHeat > 0 || this.plateHeat > 0
  }

  get nozzleText (): string {
    return this.nozzle != null ? `${Math.round(this.nozzle)}°C` : '—'
  }

  get plateText (): string {
    return this.plate != null ? `${Math.round(this.plate)}°C` : '—'
  }

  get title (): string {
    return `Nozzle ${this.nozzleText} · Plate ${this.plateText}`
  }
}
</script>

<style lang="scss" scoped>
  .heat {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding-top: 8px;
  }

  .heat__track {
    position: relative;
    display: block;
    height: 3px;
    border-radius: 999px;
    background: var(--m3d-border);
    overflow: hidden;
  }

  .heat__fill {
    position: absolute;
    left: 0;
    top: 0;
    bottom: 0;
    width: calc(var(--t) * 100%);
    border-radius: 999px;
    background: linear-gradient(90deg, #5ab8ff 0%, #80d6d1 35%, #ffc93c 70%, #ff6b5e 100%);
    background-size: calc(100% / var(--t)) 100%;
  }

  .heat__temps {
    display: flex;
    justify-content: space-between;
    gap: 8px;
    min-height: 14px;
    color: var(--m3d-text-muted);
    font-family: var(--m3d-font-mono);
    font-size: 10.5px;
    font-weight: 500;
    font-variant-numeric: tabular-nums;
    opacity: 0;
    transition: opacity var(--m3d-motion-fast, 160ms) var(--m3d-ease-standard, ease);
  }

  @media (prefers-reduced-motion: reduce) {
    .heat__temps { transition: none; }
  }

  html.m3d-reduced-motion .heat__temps { transition: none; }
</style>
