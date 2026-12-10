<template>
  <div>
    <div
      v-for="row in rows"
      :key="row.preset.id"
      class="m3-set__row mats__row"
      :class="{ 'mats__row--over': dragOver === row.preset.name }"
      :data-tid="`material-row-${row.preset.name}`"
      @dragover="$emit('dragover', $event, row.preset)"
      @dragleave="$emit('dragleave')"
      @drop="$emit('drop', $event, row.preset)"
    >
      <button
        type="button"
        class="mats__grip"
        :class="{ 'mats__grip--off': !row.pinned }"
        :draggable="row.pinned ? 'true' : 'false'"
        :aria-label="row.pinned ? `Move ${row.preset.name}: arrow keys` : `Pin ${row.preset.name} to set its order`"
        :disabled="!row.pinned"
        :data-tid="`material-grip-${row.preset.name}`"
        @dragstart="$emit('dragstart', $event, row.preset)"
        @dragend="$emit('dragend')"
        @keydown.up.prevent="$emit('nudge', row.preset, -1)"
        @keydown.down.prevent="$emit('nudge', row.preset, 1)"
      >
        <frame-icon
          name="grip"
          small
        />
      </button>
      <span
        class="mats__swatch"
        :style="{ background: row.swatch }"
      />
      <button
        type="button"
        class="mats__main"
        :data-tid="`material-open-${row.preset.name}`"
        @click="$emit('edit', row.preset)"
      >
        <span class="m3-set__label">
          <b>{{ row.preset.name }}</b>
          <span>{{ row.subtitle }}</span>
        </span>
        <span class="mats__temps">{{ row.temps }}</span>
      </button>
      <button
        type="button"
        class="mats__pin"
        :class="{ 'mats__pin--on': row.pinned }"
        :aria-pressed="row.pinned ? 'true' : 'false'"
        :aria-label="`${row.pinned ? 'Unpin' : 'Pin'} ${row.preset.name}`"
        :disabled="!row.pinned && pinsFull"
        :title="!row.pinned && pinsFull ? 'Six are pinned. Unpin one first.' : undefined"
        :data-tid="`material-pin-${row.preset.name}`"
        @click="$emit('pin', row.preset.name)"
      >
        <frame-icon
          name="pin"
          small
        />
      </button>
      <frame-icon
        name="chevronRight"
        small
        class="mats__chevron"
      />
    </div>
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import type { TemperaturePreset } from '@/store/config/types'

export interface PresetRow {
  preset: TemperaturePreset;
  pinned: boolean;
  swatch: string;
  subtitle: string;
  temps: string;
}

/** The rows of Settings › Materials: a grip, swatch, name, pin and chevron each. The page owns the state; this only draws and reports. */
@Component({})
export default class PresetRows extends Vue {
  @Prop({ type: Array, required: true }) readonly rows!: PresetRow[]
  @Prop({ type: Boolean, default: false }) readonly pinsFull!: boolean
  @Prop({ type: String, default: null }) readonly dragOver!: string | null
}
</script>

<style lang="scss" scoped>
  .mats__row {
    gap: 8px;
  }

  .mats__row--over {
    box-shadow: inset 0 2px 0 var(--m3d-accent);
  }

  .mats__grip {
    display: inline-flex;
    flex: none;
    padding: 6px 2px;
    border-radius: 8px;
    color: var(--m3d-text-muted);
    cursor: grab;

    &:focus-visible {
      outline: 2px solid var(--m3d-accent);
    }
  }

  .mats__grip--off {
    opacity: 0.25;
    cursor: default;
  }

  .mats__swatch {
    flex: none;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    box-shadow: inset 0 0 0 1px var(--m3d-border-strong);
  }

  .mats__main {
    display: flex;
    flex: 1 1 auto;
    align-items: center;
    gap: 12px;
    min-width: 0;
    color: var(--m3d-text);
    text-align: left;
  }

  .mats__temps {
    flex: none;
    color: var(--m3d-text-muted);
    font-size: 13px;
    font-variant-numeric: tabular-nums;
  }

  .mats__pin {
    display: inline-flex;
    flex: none;
    padding: 8px;
    border-radius: 10px;
    color: var(--m3d-text-muted);
    opacity: 0.55;

    &:hover:not(:disabled) {
      background: var(--m3d-hover);
    }

    &:disabled {
      opacity: 0.2;
    }
  }

  .mats__pin--on {
    color: var(--m3d-accent);
    opacity: 1;
  }

  .mats__chevron {
    flex: none;
    color: var(--m3d-text-muted);
  }
</style>
