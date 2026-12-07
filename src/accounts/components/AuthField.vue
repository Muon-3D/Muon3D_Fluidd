<template>
  <div class="auth-field">
    <label
      class="auth-field__label"
      :for="id"
    >{{ label }}</label>
    <div
      class="auth-field__well"
      :class="{ 'auth-field__well--invalid': error, 'auth-field__well--disabled': disabled }"
    >
      <input
        v-bind="$attrs"
        :id="id"
        class="auth-field__input"
        :type="type === 'password' && revealed ? 'text' : type"
        :value="value"
        :disabled="disabled"
        :aria-invalid="error ? 'true' : undefined"
        :aria-describedby="description"
        v-on="{ ...$listeners, input: onInput }"
      >
      <button
        v-if="type === 'password'"
        type="button"
        class="auth-field__toggle"
        :aria-controls="id"
        :aria-pressed="revealed ? 'true' : 'false'"
        :disabled="disabled"
        @click="revealed = !revealed"
      >
        {{ revealed ? 'Hide' : 'Show' }}
      </button>
    </div>
    <p
      v-if="error"
      :id="id + '-error'"
      class="auth-field__error"
    >
      {{ error }}
    </p>
    <p
      v-if="hint"
      :id="id + '-hint'"
      class="auth-field__hint"
    >
      {{ hint }}
    </p>
  </div>
</template>

<script lang="ts">
import { defineComponent } from 'vue'

export default defineComponent({
  name: 'AuthField',
  inheritAttrs: false,
  props: {
    id: { type: String, required: true },
    label: { type: String, required: true },
    value: { type: String, default: '' },
    type: { type: String, default: 'text' },
    error: { type: String, default: '' },
    hint: { type: String, default: '' },
    disabled: Boolean
  },
  emits: ['input'],
  data () {
    return { revealed: false }
  },
  computed: {
    description (): string | undefined {
      return [
        this.error && this.id + '-error',
        this.hint && this.id + '-hint',
        this.$attrs['aria-describedby']
      ].filter(Boolean).join(' ') || undefined
    }
  },
  methods: {
    onInput (event: Event) {
      this.$emit('input', (event.target as HTMLInputElement).value)
    }
  }
})
</script>

<style lang="scss" scoped>
.auth-field {
  display: flex;
  flex-direction: column;
  gap: var(--auth-field-gap, 8px);
}

.auth-field__label {
  color: var(--m3d-text-muted);
  font: 600 13px / 18px var(--m3d-font-sans);
}

.auth-field__well {
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: 8px;
  height: 48px;
  padding: 0 14px;
  border-radius: var(--m3d-radius-sm);
  background: var(--m3d-fill);
  --auth-field-error-ring: inset 0 0 0 0 transparent;

  &:focus-within {
    box-shadow: var(--auth-field-error-ring), 0 0 0 3.5px var(--m3d-focus-ring);
  }
}

.auth-field__well--invalid {
  --auth-field-error-ring: inset 0 0 0 1px var(--m3d-danger);
  box-shadow: var(--auth-field-error-ring);
}

.auth-field__well--disabled {
  opacity: 0.55;
}

.auth-field__input {
  flex: 1 1 0;
  min-width: 0;
  height: 100%;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--m3d-text);
  font: 400 15px / 20px var(--m3d-font-sans);

  &::placeholder {
    color: var(--m3d-text-subtle);
    opacity: 1;
  }
}

.auth-field .auth-field__well .auth-field__input:focus,
.auth-field .auth-field__well .auth-field__input:focus-visible {
  outline: none;
}

.auth-field__toggle {
  min-width: 24px;
  min-height: 24px;
  padding: 0;
  border: 0;
  background: transparent;
  color: color-mix(in srgb, var(--m3d-accent-text) 80%, var(--m3d-text));
  font: 500 13px / 18px var(--m3d-font-sans);
  cursor: pointer;

  &:focus-visible {
    outline: 3px solid var(--m3d-focus-ring);
    outline-offset: 2px;
  }
}

.auth-field__error,
.auth-field__hint {
  margin: 0;
  font: 400 13px / 18px var(--m3d-font-sans);
}

.auth-field__error { color: var(--m3d-danger); }
.auth-field__hint { color: var(--m3d-text-muted); }
</style>
