<template>
  <div
    class="pp"
    data-tid="preprint-checklist"
  >
    <div class="pp-bar">
      <span
        class="pp-count"
        role="status"
        aria-live="polite"
        data-tid="preprint-count"
      ><b>{{ checkedCount }} of 3</b> checked</span>
      <button
        type="button"
        role="checkbox"
        class="pp-all"
        :class="{ 'pp-all--on': all === true, 'pp-all--mixed': all === 'mixed' }"
        :aria-checked="allAriaChecked"
        data-tid="preprint-all"
        @click="onToggleAll"
      >
        <span
          class="pp-box"
          :class="{ 'pp-box--on': all === true || all === 'mixed' }"
          aria-hidden="true"
        >
          <frame-icon
            v-if="all === true"
            name="check"
            small
          />
          <frame-icon
            v-else-if="all === 'mixed'"
            name="minus"
            small
          />
        </span>
        <span>{{ all === true ? 'All confirmed' : 'Confirm all' }}</span>
      </button>
    </div>

    <div class="pp-list">
      <label
        v-for="item in items"
        :key="item.key"
        class="pp-row"
        :class="{ 'pp-row--on': !!value[item.key] }"
        :data-tid="`preprint-${item.key}`"
      >
        <input
          type="checkbox"
          class="pp-input"
          :checked="!!value[item.key]"
          :aria-describedby="item.key === 'material' ? materialDescId : undefined"
          @change="onToggle(item.key, $event)"
        >
        <span
          class="pp-box"
          :class="{ 'pp-box--on': !!value[item.key] }"
          aria-hidden="true"
        >
          <frame-icon
            v-if="value[item.key]"
            name="check"
            small
          />
        </span>
        <span class="pp-body">
          <span class="pp-title">{{ item.title }}</span>
          <span class="pp-line">{{ item.line }}</span>
          <span
            v-if="item.key === 'material'"
            :id="materialDescId"
            class="pp-sr"
          >{{ material.question }}</span>
          <span
            v-if="item.key === 'material'"
            class="pp-chips"
          >
            <span
              class="pp-chip"
              data-tid="preprint-material-loaded"
            >
              <span class="pp-chip__label">Loaded now</span>
              <span class="pp-chip__val">
                <span
                  v-if="loaded.loaded && loaded.colour"
                  class="pp-dot"
                  role="img"
                  :aria-label="colourLabel(loaded.colour)"
                  :style="{ background: loaded.colour }"
                  data-tid="preprint-loaded-dot"
                />{{ material.left }}
              </span>
            </span>
            <span
              class="pp-match"
              :class="`pp-match--${material.tone}`"
              data-tid="preprint-material-match"
            >
              <frame-icon
                v-if="material.tone === 'success'"
                name="check"
                small
              />
              <frame-icon
                v-else-if="material.tone === 'warning'"
                name="alert"
                small
              />
              <span>{{ material.middle }}</span>
            </span>
            <span
              class="pp-chip"
              data-tid="preprint-material-wants"
            >
              <span class="pp-chip__label">The file wants</span>
              <span class="pp-chip__val">
                <span
                  v-if="wantsColour && wants"
                  class="pp-dot"
                  role="img"
                  :aria-label="colourLabel(wantsColour)"
                  :style="{ background: wantsColour }"
                  data-tid="preprint-wants-dot"
                />{{ wantsText }}
              </span>
            </span>
          </span>
        </span>
      </label>
    </div>
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import {
  PREPRINT_ITEMS,
  allState,
  materialWords,
  toggleAll,
  type MaterialWords,
  type PreprintKey,
  type PreprintLoaded
} from '@/services/jobs/preprint'
import { colourName } from '@/services/control/model'

let instanceCount = 0

/**
 * The three-item pre-print checklist (R-152, E15-T01): plate clear, correct
 * material loaded, plate clean. Each item can be ticked on its own or all
 * together via the tri-state "Confirm all" control.
 */
@Component({})
export default class PrePrintChecklist extends Vue {
  @Prop({ type: Object, required: true })
  readonly value!: Record<PreprintKey, boolean>

  @Prop({ type: String, default: null })
  readonly wants!: string | null

  /** The colour the file was sliced for: a swatch beside "The file wants". */
  @Prop({ type: String, default: null })
  readonly wantsColour!: string | null

  @Prop({
    type: Object,
    default: () => ({ loaded: false, name: null, colour: null })
  })
  readonly loaded!: PreprintLoaded

  readonly items = PREPRINT_ITEMS
  readonly materialDescId = `preprint-material-desc-${++instanceCount}`

  get checkedCount (): number {
    return (this.value.plate ? 1 : 0) + (this.value.material ? 1 : 0) + (this.value.clean ? 1 : 0)
  }

  get all (): true | false | 'mixed' {
    return allState(this.value)
  }

  get allAriaChecked (): 'true' | 'false' | 'mixed' {
    if (this.all === true) return 'true'
    if (this.all === 'mixed') return 'mixed'
    return 'false'
  }

  /** With a colour dot, the "· any colour" tail would contradict it: the dot says the colour. */
  get wantsText (): string {
    return this.wantsColour && this.wants ? this.material.right.replace(/ · any colour$/, '') : this.material.right
  }

  /** A colour for a screen reader: its name from the list, else the hex. */
  colourLabel (colour: string): string {
    const name = colourName(colour)
    return name && name !== 'Custom colour' ? name : colour
  }

  get material (): MaterialWords {
    return materialWords(this.wants, this.loaded)
  }

  onToggleAll () {
    this.$emit('input', toggleAll(this.value))
  }

  onToggle (key: PreprintKey, event: Event) {
    const checked = (event.target as HTMLInputElement).checked
    this.$emit('input', { ...this.value, [key]: checked })
  }
}
</script>

<style lang="scss" scoped>
  .pp {
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-width: 0;
  }

  .pp-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }

  .pp-count {
    color: var(--m3d-text-muted);
    font-size: 13px;

    b {
      color: var(--m3d-text);
      font-weight: 600;
    }
  }

  .pp-all {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 8px;
    min-height: 36px;
    padding: 4px 12px 4px 6px;
    border: 1px solid var(--m3d-border);
    border-radius: var(--m3d-radius-pill, 999px);
    background: transparent;
    color: var(--m3d-text);
    font: inherit;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    user-select: none;
    transition:
      background-color var(--m3d-duration-fast) var(--m3d-ease),
      border-color var(--m3d-duration-fast) var(--m3d-ease);

    &:hover {
      background: var(--m3d-hover);
    }

    &:focus-visible {
      outline: 2px solid var(--m3d-accent);
      outline-offset: 2px;
    }
  }

  .pp-all--on {
    border-color: color-mix(in srgb, var(--m3d-accent) 50%, transparent);
    background: color-mix(in srgb, var(--m3d-accent) 7%, var(--m3d-surface));
  }

  .pp-list {
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-width: 0;
  }

  .pp-row {
    position: relative;
    display: flex;
    align-items: flex-start;
    gap: 12px;
    min-width: 0;
    padding: 14px 16px;
    border: 1.5px solid transparent;
    border-radius: 20px;
    background: var(--m3d-surface-2);
    color: var(--m3d-text);
    cursor: pointer;
    user-select: none;
    transition:
      background-color var(--m3d-duration-fast) var(--m3d-ease),
      border-color var(--m3d-duration-fast) var(--m3d-ease);

    &:has(.pp-input:focus-visible) {
      outline: 2px solid var(--m3d-accent);
      outline-offset: 2px;
    }
  }

  .pp-row--on {
    border-color: color-mix(in srgb, var(--m3d-accent) 50%, transparent);
    background: color-mix(in srgb, var(--m3d-accent) 7%, var(--m3d-surface));
  }

  .pp-input {
    position: absolute;
    opacity: 0;
    width: 1px;
    height: 1px;
    margin: 0;
  }

  .pp-box {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    border: 1.5px solid var(--m3d-border-strong);
    border-radius: 8px;
    background: var(--m3d-surface);
    color: transparent;
    transition:
      background-color var(--m3d-duration-fast) var(--m3d-ease),
      border-color var(--m3d-duration-fast) var(--m3d-ease);
  }

  .pp-box--on {
    border-color: var(--m3d-accent);
    background: var(--m3d-accent);
    color: var(--m3d-on-accent, var(--m3d-surface));
  }

  .pp-body {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
  }

  .pp-title {
    color: var(--m3d-text);
    font-size: 14.5px;
    font-weight: 600;
    line-height: 1.35;
  }

  .pp-line {
    color: var(--m3d-text-muted);
    font-size: 12.5px;
    line-height: 1.4;
  }

  .pp-sr {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
    border: 0;
  }

  .pp-chips {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    margin-top: 8px;
    min-width: 0;
  }

  .pp-chip {
    display: flex;
    flex: 1 1 130px;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    padding: 7px 10px;
    border: 1px solid var(--m3d-border);
    border-radius: 12px;
    background: var(--m3d-surface);
  }

  .pp-chip__label {
    color: var(--m3d-text-muted);
    font-size: 11px;
    font-weight: 500;
    line-height: 1.2;
  }

  .pp-dot {
    display: inline-block;
    width: 10px;
    height: 10px;
    margin-right: 6px;
    border-radius: 50%;
    box-shadow: inset 0 0 0 1px var(--m3d-border-strong);
    vertical-align: -1px;
  }

  .pp-chip__val {
    color: var(--m3d-text);
    font-size: 13px;
    font-weight: 600;
    line-height: 1.3;
    overflow-wrap: anywhere;
  }

  .pp-match {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 4px;
    font-size: 12.5px;
    font-weight: 600;
    white-space: nowrap;
  }

  .pp-match--success {
    color: color-mix(in srgb, var(--m3d-success) 82%, var(--m3d-text));
  }

  .pp-match--warning {
    color: color-mix(in srgb, var(--m3d-warning) 82%, var(--m3d-text));
  }

  .pp-match--muted {
    color: var(--m3d-text-muted);
  }

  @media (max-width: 600px) {
    .pp-all {
      min-height: 44px;
      padding: 6px 14px 6px 10px;
    }

    .pp-row {
      padding: 12px 14px;
    }

    .pp-chips {
      flex-direction: column;
      align-items: stretch;
    }

    .pp-chip {
      flex: none;
    }
  }
</style>
