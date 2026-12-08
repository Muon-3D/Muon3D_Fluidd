<template>
  <div>
    <div
      class="code-boxes"
      role="group"
      aria-label="6-digit code"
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
        maxlength="1"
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
      v-if="error"
      :id="errorId"
      class="code-boxes__error"
      role="alert"
    >
      {{ error }}
    </p>
  </div>
</template>

<script lang="ts">
import { defineComponent } from 'vue'

const LENGTH = 6
let nextErrorId = 0

function emptyDigits (): string[] {
  return Array(LENGTH).fill('')
}

export default defineComponent({
  name: 'CodeBoxes',
  props: {
    error: { type: String, default: '' },
    // Increment for every rejected submission, including when the message is unchanged.
    rejectionCount: { type: Number, default: undefined },
    loading: Boolean
  },
  emits: ['complete'],
  data () {
    return { digits: emptyDigits(), lastComplete: '', errorId: `code-boxes-error-${++nextErrorId}` }
  },
  watch: {
    error (message: string) {
      if (message && this.rejectionCount === undefined) this.reset()
    },
    rejectionCount () {
      this.reset()
    }
  },
  methods: {
    reset () {
      this.digits = emptyDigits()
      this.lastComplete = ''
      this.$nextTick(() => this.focusBox(0))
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
      if (!digit) this.lastComplete = ''
    },
    complete () {
      const code = this.digits.join('')
      if (code.length === LENGTH && code !== this.lastComplete) {
        this.lastComplete = code
        this.$emit('complete', code)
      }
    }
  }
})
</script>

<style lang="scss" scoped>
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
  border-radius: var(--m3d-radius-sm);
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

@media (width < 768px) {
  .code-boxes__input {
    height: 52px;
    font-size: 21px;
  }
}
</style>
