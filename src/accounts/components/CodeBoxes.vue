<template>
  <div>
    <AuthField
      v-if="recovery"
      :id="errorId + '-recovery'"
      label="Recovery code"
      autocomplete="off"
      autocapitalize="none"
      spellcheck="false"
      maxlength="32"
      :value="saved"
      :disabled="loading"
      :error="error"
      @input="onRecovery"
    />
    <span
      v-else-if="label"
      class="code-boxes__label"
    >{{ label }}</span>
    <div
      v-if="!recovery"
      class="code-boxes"
      role="group"
      :aria-label="label ? label + ', 6-digit code' : '6-digit code'"
      @paste.prevent="onPaste"
    >
      <input
        v-for="(digit, index) in digits"
        :key="index"
        ref="boxes"
        class="code-boxes__input"
        type="text"
        inputmode="numeric"
        pattern="[0-9]*"
        :maxlength="index === 0 ? 6 : 1"
        :autocomplete="index === 0 ? 'one-time-code' : 'off'"
        :aria-label="'Digit ' + (index + 1) + ' of 6'"
        :aria-invalid="error ? 'true' : undefined"
        :aria-describedby="error ? errorId : undefined"
        :value="digit"
        :readonly="loading"
        @input="onInput(index, $event)"
        @keydown="onKeydown(index, $event)"
        @focus="selectDigit"
      >
    </div>
    <p
      v-if="error && !recovery"
      :id="errorId"
      class="code-boxes__error"
      role="alert"
    >
      {{ error }}
    </p>
    <button
      v-if="allowRecovery"
      class="code-boxes__switch"
      type="button"
      data-tid="use-recovery"
      :disabled="loading"
      @click="switchMethod"
    >
      {{ recovery ? 'Use your authenticator app instead' : 'Use a recovery code' }}
    </button>
  </div>
</template>

<script lang="ts">
import { defineComponent } from 'vue'
import AuthField from './AuthField.vue'

const LENGTH = 6
let nextErrorId = 0

function emptyDigits (): string[] {
  return Array(LENGTH).fill('')
}

export default defineComponent({
  name: 'CodeBoxes',
  components: { AuthField },
  props: {
    label: { type: String, default: '' },
    allowRecovery: Boolean,
    autofocus: Boolean,
    error: { type: String, default: '' },
    // Increment for every rejected submission, including when the message is unchanged.
    rejectionCount: { type: Number, default: undefined },
    loading: Boolean
  },
  emits: ['complete', 'input', 'recovery'],
  data () {
    return { recovery: false, saved: '', digits: emptyDigits(), lastComplete: '', errorId: `code-boxes-error-${++nextErrorId}` }
  },
  watch: {
    error (message: string) {
      if (message && this.rejectionCount === undefined) this.reset()
    },
    rejectionCount () {
      this.reset()
    }
  },
  mounted () {
    if (this.autofocus) this.focusFirst()
  },
  methods: {
    focusFirst () {
      this.$nextTick(() => this.$el.querySelector('input')?.focus())
    },
    switchMethod () {
      this.recovery = !this.recovery
      this.$emit('recovery', this.recovery)
      this.reset()
    },
    onRecovery (value: string) {
      this.saved = value
      this.$emit('input', value.trim().length <= 32 ? value.trim() : '')
    },
    reset () {
      this.saved = ''
      this.$emit('input', '')
      this.digits = emptyDigits()
      this.lastComplete = ''
      this.focusFirst()
    },
    focusBox (index: number) {
      const boxes = this.$refs.boxes as HTMLInputElement[]
      boxes[Math.max(0, Math.min(index, LENGTH - 1))]?.focus()
    },
    selectDigit (event: FocusEvent) {
      (event.target as HTMLInputElement).select()
    },
    onInput (index: number, event: Event) {
      const box = event.target as HTMLInputElement
      if (this.loading || /\D/.test(box.value)) {
        box.value = this.digits[index]
        return
      }
      if (box.value.length >= LENGTH && index === 0) {
        this.fillDigits(0, box.value)
        box.value = this.digits[0]
        return
      }
      const digit = box.value.slice(-1)
      this.setDigit(index, digit)
      box.value = digit
      if (digit) this.focusBox(index + 1)
      this.complete()
    },
    onKeydown (index: number, event: KeyboardEvent) {
      const destinations: Record<string, number> = {
        ArrowLeft: index - 1,
        ArrowRight: index + 1,
        Home: 0,
        End: LENGTH - 1
      }
      if (event.key in destinations) {
        event.preventDefault()
        this.focusBox(destinations[event.key])
      } else if (event.key === 'Backspace' && !this.loading && !this.digits[index] && index > 0) {
        event.preventDefault()
        this.setDigit(index - 1, '')
        this.focusBox(index - 1)
      }
    },
    onPaste (event: ClipboardEvent) {
      if (this.loading) return
      const digits = (event.clipboardData?.getData('text') ?? '').replace(/\D/g, '')
      if (!digits) return
      const boxes = this.$refs.boxes as HTMLInputElement[]
      const focused = boxes.indexOf(document.activeElement as HTMLInputElement)
      this.fillDigits(digits.length >= LENGTH ? 0 : Math.max(0, focused), digits)
    },
    fillDigits (start: number, digits: string) {
      const pasted = digits.slice(0, LENGTH - start)
      this.digits.splice(start, pasted.length, ...pasted)
      this.focusBox(start + pasted.length)
      this.complete()
    },
    setDigit (index: number, digit: string) {
      this.digits.splice(index, 1, digit)
      if (!digit) {
        this.lastComplete = ''
        this.$emit('input', '')
      }
    },
    complete () {
      const code = this.digits.join('')
      if (code.length === LENGTH && code !== this.lastComplete) {
        this.lastComplete = code
        this.$emit('input', code)
        this.$emit('complete', code)
      }
    }
  }
})
</script>

<style lang="scss" scoped>
.code-boxes__label {
  display: block;
  margin-bottom: 8px;
  color: var(--m3d-text);
  font: 600 14px / 1.4 var(--m3d-font-sans);
}

.code-boxes__switch {
  margin-top: 12px;
  padding: 4px 0;
  border: 0;
  background: none;
  color: var(--m3d-accent-text);
  font: inherit;
  cursor: pointer;
}

.code-boxes {
  display: flex;
  gap: 8px;
  width: 100%;
}

.code-boxes__input {
  box-sizing: border-box;
  flex: 1 1 0;
  min-width: 0;
  height: 56px;
  padding: 0;
  border: 0;
  border-radius: 14px;
  background: var(--m3d-fill);
  color: var(--m3d-text);
  font: 500 22px / 1 var(--m3d-font-mono);
  text-align: center;
  --code-box-ring: var(--m3d-accent);

  &[aria-invalid] {
    --code-box-ring: var(--m3d-danger);
    box-shadow: inset 0 0 0 1px var(--code-box-ring);
  }
}

.code-boxes input.code-boxes__input:focus,
.code-boxes input.code-boxes__input:focus-visible {
  outline: none;
  box-shadow: inset 0 0 0 1px var(--code-box-ring), 0 0 0 3.5px var(--m3d-focus-ring);
}

.code-boxes__error {
  margin: 8px 0 0;
  color: var(--m3d-danger);
  font: 400 13px / 18px var(--m3d-font-sans);
}
</style>
