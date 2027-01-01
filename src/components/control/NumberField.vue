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
      :aria-describedby="invalid ? errorId : undefined"
      @focus="focused = true"
      @input="onInput"
      @keydown.enter="enter"
      @keydown.tab.exact="tab"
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
    <number-actions
      v-if="open"
      ref="actions"
      :pending="pending"
      :now="now"
      :words="words"
      :error-id="errorId"
      :error="invalid ? error : ''"
      @back="focusInput"
      @send="commit"
      @discard="cancel"
    />
  </component>
</template>

<script lang="ts">
import { watch } from 'vue'
import { Component, Prop, Vue } from 'vue-property-decorator'
import type ControlMixin from '@/mixins/control'
import { commandOf } from '@/services/console/typed-gcode'
import { headStatus } from '@/services/control/safe-move'
import { liveHeater } from '@/services/heater'
import { numberDrafts } from '@/services/control/number-drafts'
import NumberActions from './NumberActions.vue'

let nextErrorId = 0
const motion = new Set(['G0', 'G1', 'G2', 'G3', 'G28', 'M18', 'M84', 'MUON_JOG', 'SET_GCODE_OFFSET',
  'LOAD_FILAMENT', 'UNLOAD_FILAMENT', 'FILAMENT_LOAD', 'FILAMENT_UNLOAD', 'M701', 'M702'])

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

  @Prop(Object) readonly commandContext?: ControlMixin
  @Prop(String) readonly axis?: string
  @Prop(String) readonly heater?: string

  focused = false
  started = ''
  unwatch?: () => void
  draft: string | null = null
  invalid = false
  errorId = `number-error-${++nextErrorId}`

  get open () { return !!this.commandContext && this.draft !== null }
  get pending () { return this.open && !this.focused }

  get words () {
    const word = (key: string, fallback: string) => String(this.$i18n?.t(`app.number_field.${key}`) ?? fallback)
    return {
      pending: word('pending', 'not sent'),
      send: word('send', 'Send'),
      discard: word('discard', 'Discard draft'),
      now: word('now', 'now'),
      target: word('target', 'Target').toLocaleLowerCase()
    }
  }

  get now () {
    const live = this.shown || '—'
    if (this.axis) return `${this.axis} ${this.words.now} ${live} mm`
    const name = this.heater === 'extruder' ? 'Nozzle' : this.label.replace(/ target$/, '')
    return `${name} ${this.words.target} ${live} °C`
  }

  get error () {
    return this.axis ? `${this.axis} goes from ${this.min} to ${this.max}` : `Enter a number${this.rangeHint}.`
  }

  mounted () {
    if (this.axis) {
      this.focusInput()
      this.input.select()
    }
  }

  beforeDestroy () { this.clear() }
  deactivated () { if (this.open) this.reset() }

  reset () {
    this.clear()
    if (this.axis) this.$emit('finish')
  }

  get input () { return this.$refs.input as HTMLInputElement }
  focusInput () { this.input.focus() }

  tab (event: KeyboardEvent) {
    if (!this.open) return
    event.preventDefault()
    const actions = this.$refs.actions as NumberActions
    actions.$el.querySelector('button')?.focus()
  }

  enter (event: KeyboardEvent) {
    if (this.commandContext && (event.target !== this.input || event.repeat || event.isComposing || event.keyCode === 229)) return
    event.preventDefault()
    this.commit()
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
    return this.draft ?? this.shown
  }

  /** The same check on first input, on changes, on outgoing commands and at the press. */
  context (script = ''): string {
    const panel = this.commandContext!
    const { printer: { printer }, socket } = panel.$store.state
    if (!panel.controlReady || printer.readingsStale || socket?.stalled || socket?.disconnecting ||
        socket?.open === false || socket?.apiConnected === false) return ''
    if (this.heater) {
      const h = panel.heaters.find(h => h.name === this.heater)
      if (!h || liveHeater(panel.$store, h.key || h.name, h).target === null ||
          script.includes(`SET_HEATER_TEMPERATURE HEATER=${h.name} `) || script.includes('TURN_OFF_HEATERS')) return ''
    } else {
      if (!headStatus.fresh || !printer.toolhead?.position || printer['mcu toolhead']?.non_critical_disconnected) return ''
      if (script && script.split('\n').some(line => motion.has(commandOf(line)))) return ''
    }
    return JSON.stringify([panel.panelTarget, panel.$route?.path, printer.print_stats?.state, printer.print_stats?.filename,
      panel.printerPrinting, panel.printerPaused, panel.homedAxes])
  }

  onInput (event: Event) {
    if (this.commandContext && !this.open) {
      numberDrafts.active?.reset()
      this.started = this.context()
      if (!this.started || this.disabled) {
        this.input.value = this.shown
        return
      }
      numberDrafts.active = this
      // Even loss and return in one render cycle ends the draft.
      this.unwatch = watch(this.context, this.reset, { flush: 'sync' })
      window.addEventListener('pagehide', this.reset)
    }
    this.draft = (event.target as HTMLInputElement).value
    this.invalid = false
  }

  check (script = '') {
    if (!this.disabled && (!this.commandContext || this.started === this.context(script))) return true
    this.reset()
    return false
  }

  commit () {
    const draft = this.draft
    if (draft === null || !this.check()) return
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
    if (numberDrafts.active !== this) return
    numberDrafts.active = undefined
    this.unwatch?.()
    window.removeEventListener('pagehide', this.reset)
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
