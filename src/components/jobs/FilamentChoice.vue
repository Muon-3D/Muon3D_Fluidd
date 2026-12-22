<template>
  <fieldset
    class="fil-choice"
    data-tid="filament-choice"
  >
    <legend>Filament</legend>
    <label
      v-for="m in choices"
      :key="m.name"
      class="fil-choice__chip"
      :class="{ 'fil-choice__chip--on': m.name === value }"
      :data-tid="`filament-${m.name}`"
    >
      <input
        type="radio"
        :name="group"
        :value="m.name"
        :checked="m.name === value"
        @change="$emit('input', m.name)"
      >
      <span
        class="fil-choice__swatch"
        :style="{ background: m.colour }"
        aria-hidden="true"
      />
      {{ m.name }}
      <span
        v-if="m.name === loaded"
        class="fil-choice__loaded"
      >loaded</span>
    </label>
  </fieldset>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import type { MaterialChoice } from '@/services/control/model'

let groups = 0

/**
 * Which filament a model is sliced for (KAN-12617): Control's own materials,
 * the loaded one marked. It is a choice for this file only: it never changes
 * what the printer is recorded as having loaded, which the check before a
 * print compares the file with.
 */
@Component({})
export default class FilamentChoice extends Vue {
  @Prop({ type: Array, required: true }) readonly choices!: MaterialChoice[]
  @Prop({ type: String, default: null }) readonly value!: string | null
  /** The loaded material's name, when there is filament in the printer and it is known. */
  @Prop({ type: String, default: null }) readonly loaded!: string | null

  group = `filament-choice-${++groups}`
}
</script>

<style lang="scss" scoped>
  .fil-choice {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;

    legend {
      margin-bottom: 8px;
      padding: 0;
      font-size: 13px;
      font-weight: 600;
    }
  }

  .fil-choice__chip {
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: 40px;
    padding: 0 14px 0 12px;
    border: 1px solid transparent;
    border-radius: 12px;
    background: var(--m3d-surface-2);
    font-size: 14px;
    cursor: pointer;

    // The radio itself is for the keyboard and screen readers: the chip shows its state.
    input {
      position: absolute;
      inset: 0;
      margin: 0;
      opacity: 0;
      cursor: pointer;
    }

    &:has(input:focus-visible) {
      outline: 2px solid var(--m3d-accent);
      outline-offset: 2px;
    }
  }

  .fil-choice__chip--on {
    border-color: var(--m3d-accent);
    background: color-mix(in srgb, var(--m3d-accent) 14%, transparent);
    font-weight: 600;
  }

  .fil-choice__swatch {
    flex: none;
    width: 14px;
    height: 14px;
    border: 1px solid var(--m3d-border-strong, var(--m3d-border));
    border-radius: 50%;
  }

  .fil-choice__loaded {
    color: var(--m3d-text-muted);
    font-size: 12px;
    font-weight: 400;
  }
</style>
