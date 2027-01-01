<template>
  <component
    :is="commandContext ? 'span' : 'label'"
    :class="[axis ? 'number-axis' : 'numfield', { 'number-pending': pending, 'numfield--disabled': disabled, 'numfield--accent': accent }]"
    @keydown.esc.stop.prevent="cancel"
    @click.self="focusInput"
  >
    <input
      ref="input"
      :class="{ po__input: axis }"
      :data-tid="axis ? `axis-input-${axis.toLowerCase()}` : undefined"
      type="text"
      inputmode="decimal"
      :value="text"
      :disabled="disabled"
      :aria-label="label"
      :aria-invalid="invalid ? 'true' : undefined"
      :aria-describedby="invalid && (!commandContext || open) ? errorId : undefined"
      @focus="onFocus"
      @input="onInput"
      @keydown.enter.prevent="commit"
      @blur="onBlur"
    >
    <span
      v-if="unit"
      class="numfield__unit"
      @click="focusInput"
    >{{ unit }}</span>
    <span
      v-if="invalid && !commandContext"
      :id="errorId"
      class="numfield__error"
      role="status"
    >Enter a number{{ rangeHint }}.</span>
    <span
      v-if="commandContext"
      role="status"
      class="number-status"
    >{{ pending ? words.pending : '' }}</span>
    <number-actions
      v-if="open"
      :pending="pending"
      :now="now"
      :words="words"
      :error-id="errorId"
      :error="invalid ? error : ''"
      @send="commit"
      @discard="cancel"
    />
  </component>
</template>

<script lang="ts">
import { Component, Prop, Vue, Watch } from 'vue-property-decorator'
import { numberDrafts } from '@/services/control/number-drafts'
import NumberActions from './NumberActions.vue'

let nextErrorId = 0

/** Settings accept blur. A printer command requires Enter or the tick. */
@Component({ components: { NumberActions } })
export default class NumberField extends Vue {
  @Prop({ type: Number, default: null })
  readonly value!: number | null

  @Prop({ type: String, default: '' })
  readonly unit!: string

  @Prop({ type: String, default: '' })
  readonly label!: string

  @Prop({ type: Number, default: -Infinity })
  readonly min!: number

  @Prop({ type: Number, default: Infinity })
  readonly max!: number

  /** Digits after the point shown. */
  @Prop({ type: Number, default: 0 })
  readonly decimals!: number

  @Prop({ type: Boolean })
  readonly disabled?: boolean

  @Prop({ type: Boolean })
  readonly accent?: boolean

  @Prop(Function) readonly commandContext?: () => string
  @Prop(String) readonly axis?: string
  @Prop(String) readonly heater?: string

  focused = false
  started = ''
  draft: string | null = null
  invalid = false
  errorId = `number-error-${++nextErrorId}`

  get context () { return this.commandContext?.() ?? '' }
  get open () { return !!this.commandContext && this.draft !== null && numberDrafts.active === this.errorId }
  get pending () { return !!this.commandContext && this.draft !== null && !this.focused }

  get words () {
    const word = (key: string, fallback: string) => String(this.$i18n?.t(`app.number_field.${key}`) ?? fallback)
    return {
      pending: word('pending', 'not sent'),
      send: word('send', 'Send'),
      discard: word('discard', 'Discard draft'),
      now: word('now', 'now'),
      target: word('target', 'Target')
    }
  }

  get now () {
    const live = this.shown || '—'
    return this.axis ? `${this.axis} ${this.words.now} ${live} mm` : `${this.words.target} ${live} °C`
  }

  get error () {
    return this.axis ? `${this.axis} goes from ${this.min} to ${this.max}` : `Enter a number${this.rangeHint}.`
  }

  mounted () {
    if (!this.commandContext) return
    window.addEventListener('pagehide', this.reset)
    if (this.heater) numberDrafts.$on('heater', this.onHeater)
    if (this.axis) {
      this.focusInput()
      this.input.select()
    }
  }

  beforeDestroy () {
    if (!this.commandContext) return
    window.removeEventListener('pagehide', this.reset)
    numberDrafts.$off('heater', this.onHeater)
    this.clear()
  }

  deactivated () { if (this.commandContext) this.reset() }

  onHeater (name?: string) {
    if (!name || name === this.heater) this.reset()
  }

  @Watch('context')
  reset () {
    this.clear()
    if (this.axis) this.$emit('finish')
  }

  @Watch('disabled')
  onDisabled () {
    if (this.disabled && this.commandContext) this.reset()
  }

  get input () { return this.$refs.input as HTMLInputElement }
  focusInput () { this.input.focus() }

  onFocus () {
    this.focused = true
    if (this.commandContext) numberDrafts.active = this.errorId
  }

  onBlur () {
    this.focused = false
    if (!this.commandContext) this.commit()
    else if (this.axis && this.draft === null) this.$emit('finish')
  }

  get rangeHint (): string {
    if (Number.isFinite(this.min) && Number.isFinite(this.max)) return ` from ${this.min} to ${this.max}${this.unit ? ` ${this.unit}` : ''}`
    if (Number.isFinite(this.min)) return ` of at least ${this.min}${this.unit ? ` ${this.unit}` : ''}`
    if (Number.isFinite(this.max)) return ` no greater than ${this.max}${this.unit ? ` ${this.unit}` : ''}`
    return ''
  }

  get shown (): string {
    return this.value === null || !Number.isFinite(this.value) ? '' : this.value.toFixed(this.decimals)
  }

  get text (): string {
    return this.draft !== null ? this.draft : this.shown
  }

  onInput (event: Event) {
    if (this.commandContext) {
      if (this.draft === null) this.started = this.context
      numberDrafts.active = this.errorId
    }
    this.draft = (event.target as HTMLInputElement).value
    this.invalid = false
  }

  commit () {
    const draft = this.draft
    if (draft === null) return
    if (this.disabled || (this.commandContext && this.started !== this.context)) {
      this.cancel()
      return
    }
    const text = draft.trim().replace(',', '.')
    const n = Number(text)
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text) || !Number.isFinite(n) || !(n >= this.min && n <= this.max)) {
      this.invalid = true
      return
    }
    this.clear()
    if (n !== this.value) this.$emit('change', n)
    if (this.axis) this.$emit('finish')
  }

  clear () {
    this.draft = null
    this.invalid = false
    if (this.commandContext && numberDrafts.active === this.errorId) numberDrafts.active = ''
  }

  cancel () {
    this.reset()
    this.input.blur()
  }
}
</script>

<style lang="scss" scoped>
  .numfield {
    position: relative;
    display: inline-flex;
    flex: none;
    align-items: baseline;
    justify-content: flex-end;
    gap: 4px;
    min-width: 92px;
    height: 32px;
    padding: 0 10px;
    border-radius: 10px;
    background: var(--m3d-surface-2);
    cursor: text;

    &:focus-within {
      box-shadow: inset 0 0 0 1.5px var(--m3d-accent);
    }

    input {
      width: 60px;
      min-width: 0;
      margin-top: 6px;
      border: 0;
      outline: none;

      /* KAN-9744: the box shows the one focus ring (focus-within); the global :focus-visible ring on the input would be a second. */
      &:focus-visible {
        outline: none;
      }
      background: transparent;
      color: var(--m3d-text);
      font: inherit;
      font-size: 14px;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
      text-align: right;
    }
  }

  .number-status {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }

  .number-axis { display: contents; }

  .numfield.number-pending { box-shadow: inset 0 0 0 1.5px var(--m3d-warning); }
  .number-pending input { color: var(--m3d-warning); }

  .numfield--accent input {
    color: var(--m3d-accent);
  }

  .numfield--disabled {
    opacity: 0.5;
    cursor: default;
  }

  .numfield__unit {
    color: var(--m3d-text-subtle);
    font-size: 11px;
  }

  .numfield__error {
    position: absolute;
    top: 100%;
    right: 0;
    z-index: 1;
    width: max-content;
    max-width: 240px;
    padding: 4px 8px;
    border-radius: 6px;
    background: var(--m3d-surface-2);
    color: var(--m3d-text);
    font-size: 11px;
  }

  @supports (-webkit-touch-callout: none) {
    .numfield input { width: 70px; }
  }
</style>
