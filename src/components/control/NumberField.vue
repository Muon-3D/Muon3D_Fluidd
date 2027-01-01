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
      :value="draft ?? shown"
      :disabled="disabled"
      :readonly="ended"
      :aria-label="label"
      :aria-invalid="invalid ? 'true' : undefined"
      :aria-describedby="invalid ? errorId : undefined"
      @pointerdown="endNotice"
      @focus="focused = true"
      @input="onInput"
      @keydown.enter="enter"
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
  </component>
</template>

<script lang="ts">
import { watch } from 'vue'
import { Component, Prop, Vue } from 'vue-property-decorator'
import type ControlMixin from '@/mixins/control'
import { headStatus } from '@/services/control/safe-move'
import { liveHeater } from '@/services/heater'
import { numberDrafts } from '@/services/control/number-drafts'

let nextErrorId = 0
interface Context {
  key: string
  duration: number
  position: number[]
}

/** Settings accept blur. A printer command requires Enter or the tick. */
@Component
export default class NumberField extends Vue {
  @Prop({ type: Number, default: null }) readonly value!: number | null
  @Prop({ type: String, default: '' }) readonly unit!: string
  @Prop({ type: String, default: '' }) readonly label!: string
  @Prop({ type: Number, default: -Infinity }) readonly min!: number
  @Prop({ type: Number, default: Infinity }) readonly max!: number
  /** Digits after the point shown. */
  @Prop({ type: Number, default: 0 }) readonly decimals!: number
  @Prop({ type: Boolean }) readonly disabled?: boolean
  @Prop({ type: Boolean }) readonly accent?: boolean
  @Prop(Object) readonly commandContext?: ControlMixin
  @Prop(String) readonly axis?: string
  @Prop(String) readonly heater?: string
  /** Which row it is in, where a heater can have more than one. */
  @Prop(String) readonly row?: string

  focused = false
  started?: Context
  timeout?: number
  unwatch?: () => void
  draft: string | null = null
  invalid = false
  why = ''
  errorId = `number-error-${++nextErrorId}`

  get open () { return !!this.commandContext && this.draft !== null }
  get pending () { return this.open && !this.focused }

  get words () {
    const word = (key: string, fallback: string) => String(this.$i18n?.t(`app.number_field.${key}`) ?? fallback)
    return {
      changed: word('changed', 'Not sent: the printer changed.'),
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

  get limits () {
    const panel = this.commandContext
    if (!panel) return { min: this.min, max: this.max }
    if (this.heater) return { min: 0, max: panel.heaters.find(h => h.name === this.heater)?.maxTemp ?? 300 }
    const i = 'XYZ'.indexOf(this.axis!)
    return { min: panel.axisMin[i], max: panel.axisMax[i] }
  }

  /** With its number: on a phone the field itself can lie under the top bar once the number pad has closed. */
  get unsent () { return `${(this.draft ?? '').trim()} ${this.axis ? 'mm' : '°C'} · ${this.words.pending}` }

  get notice () {
    const { pending, changed } = this.words
    return this.why ? `${pending.charAt(0).toLocaleUpperCase()}${pending.slice(1)}: ${this.why}` : changed
  }

  get error () {
    const { min, max } = this.limits
    return this.axis ? `${this.axis} goes from ${min} to ${max}` : `Enter a number${this.rangeHint}.`
  }

  mounted () {
    if (this.axis) {
      this.focusInput()
      this.input.select()
    }
  }

  beforeDestroy () { if (this.open) this.refuse() }
  deactivated () { if (this.open) this.refuse() }

  get input () { return this.$refs.input as HTMLInputElement }
  focusInput () { this.input.focus() }

  enter (event: KeyboardEvent) {
    if (this.commandContext && (event.target !== this.input || event.repeat || event.isComposing || event.keyCode === 229)) return
    event.preventDefault()
    this.commit()
  }

  /** "Not sent" stands. What is still being typed belongs to the number that ended: none of it starts a new one. */
  get ended (): boolean { return !!this.commandContext && !this.open && this.commandContext.numberField === this }

  endNotice () {
    if (!this.ended) return
    window.clearTimeout(this.timeout)
    this.commandContext!.numberField = null
  }

  onBlur () {
    this.focused = false
    if (!this.commandContext) this.commit()
    else if (this.axis && this.draft === null) this.$emit('finish')
  }

  get rangeHint (): string {
    const { min, max } = this.limits
    if (Number.isFinite(min) && Number.isFinite(max)) return ` from ${min} to ${max}${this.unit ? ` ${this.unit}` : ''}`
    if (Number.isFinite(min)) return ` of at least ${min}${this.unit ? ` ${this.unit}` : ''}`
    if (Number.isFinite(max)) return ` no greater than ${max}${this.unit ? ` ${this.unit}` : ''}`
    return ''
  }

  get shown (): string {
    return this.value === null || !Number.isFinite(this.value) ? '' : this.value.toFixed(this.decimals)
  }

  context (): Context | undefined {
    const panel = this.commandContext!
    const { printer: { printer }, socket } = panel.$store.state
    if (this.disabled || !panel.controlReady || printer.readingsStale || socket?.stalled || socket?.disconnecting ||
        socket?.open === false || socket?.apiConnected === false) return
    const stats = printer.print_stats
    const file = stats?.filename ?? ''
    const key: unknown[] = [panel.panelTarget, panel.$route?.path, stats?.state, file, panel.jobIdFor(file),
      panel.printerPrinting, panel.printerPaused]
    let position: number[] = []
    if (this.heater) {
      const h = panel.heaters.find(h => h.name === this.heater)
      const target = h && liveHeater(panel.$store, h.key || h.name, h).target
      if (target == null) return
      key.push(target)
    } else {
      if (!headStatus.fresh || !printer.toolhead?.position || printer['mcu toolhead']?.non_critical_disconnected) return
      position = panel.position.slice(0, 3)
      if (position.length !== 3 || !position.every(Number.isFinite)) return
      key.push(panel.homedAxes, panel.gcodeOffset, printer.gcode_move?.homing_origin)
    }
    return { key: JSON.stringify(key), duration: stats?.total_duration ?? 0, position }
  }

  current () {
    const now = this.context()
    const start = this.started
    return !!now && !!start && now.key === start.key && now.duration >= start.duration &&
      now.position.every((v, i) => v >= start.position[i] - 0.05 && v <= start.position[i] + 0.05)
  }

  onInput (event: Event) {
    if (this.commandContext && !this.open) {
      numberDrafts.active?.refuse()
      window.clearTimeout(this.timeout)
      this.commandContext.numberField = this
      this.started = this.context()
      if (!this.started) {
        this.input.value = this.shown
        return this.refuse()
      }
      numberDrafts.active = this
      // Even loss and return in one render cycle ends the draft.
      this.unwatch = watch(this.current, this.refuse, { flush: 'sync' })
      window.addEventListener('pagehide', this.refuse)
    }
    this.draft = (event.target as HTMLInputElement).value
    this.invalid = false
  }

  refuse (why: unknown = '') {
    const panel = this.commandContext!
    this.clear()
    this.why = typeof why === 'string' ? why : ''
    panel.numberField = this
    const close = () => {
      // The row below moves up as this goes: never from under a press.
      if (document.querySelector('.muon-content :active')) {
        this.timeout = window.setTimeout(close, 300)
        return
      }
      // What is still typed then goes nowhere. The field may be gone with its tile.
      if (this.focused) this.input?.blur()
      if (panel.numberField === this) panel.numberField = null
    }
    this.timeout = window.setTimeout(close, 4000)
    if (!this.focused && this.axis) this.$emit('finish')
    this.$nextTick(() => {
      if (!this.open && this.input === document.activeElement) this.input.select()
    })
  }

  commit () {
    const draft = this.draft
    if (draft === null) return
    if (this.disabled && !this.commandContext) return this.clear()
    if (this.commandContext && !this.current()) return this.refuse()
    const text = draft.trim().replace(',', '.')
    const n = Number(text)
    const { min, max } = this.limits
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text) || !Number.isFinite(n) || !(n >= min && n <= max)) {
      this.invalid = true
      return
    }
    const why = this.axis ? this.commandContext?.moveRefusal({ [this.axis]: n }) : ''
    if (why) return this.refuse(why)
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
    window.removeEventListener('pagehide', this.refuse)
    this.commandContext!.numberField = null
  }

  cancel () {
    this.clear()
    if (this.axis) this.$emit('finish')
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
