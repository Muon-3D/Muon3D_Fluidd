<template>
  <button
    class="auth-button"
    :class="['auth-button--' + variant, { 'auth-link': variant === 'link' }]"
    :type="type"
    :disabled="disabled && !$attrs['aria-describedby']"
    :aria-disabled="disabled ? 'true' : undefined"
    :aria-busy="loading ? 'true' : undefined"
    @click="onClick"
  >
    <span
      v-if="$slots.icon || $scopedSlots.icon"
      class="auth-button__icon"
      aria-hidden="true"
    >
      <slot name="icon" />
    </span>
    <slot />
    <template v-if="loading">
      <span
        class="auth-button__spinner"
        aria-hidden="true"
      />
      <span
        class="auth-button__ellipsis"
        aria-hidden="true"
      >…</span>
    </template>
  </button>
</template>

<script lang="ts">
import { defineComponent, type PropType } from 'vue'

type Variant = 'primary' | 'secondary' | 'quiet' | 'link'
type ButtonType = 'button' | 'submit' | 'reset'

export default defineComponent({
  name: 'AuthButton',
  props: {
    variant: { type: String as PropType<Variant>, default: 'primary' },
    type: { type: String as PropType<ButtonType>, default: 'button' },
    disabled: Boolean,
    loading: Boolean
  },
  emits: ['click'],
  methods: {
    onClick (event: MouseEvent) {
      if (this.disabled || this.loading) {
        event.preventDefault()
        event.stopPropagation()
        return
      }
      this.$emit('click', event)
    }
  }
})
</script>

<style lang="scss" scoped>
.auth-button {
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 9px;
  width: 100%;
  min-width: 96px;
  height: 44px;
  padding: 0 18px;
  border: 0;
  border-radius: var(--m3d-radius-pill);
  background: var(--m3d-accent);
  color: var(--m3d-on-accent);
  font: 600 14px / 20px var(--m3d-font-sans);
  cursor: pointer;
  transition: transform var(--m3d-motion-press-out) var(--m3d-ease-standard);

  @media (width < 768px) {
    height: 50px;
    font-size: 15px;
  }

  .auth-row > & {
    width: auto;
  }

  &:focus-visible {
    outline: none;
    box-shadow: 0 0 0 2px var(--m3d-bg), 0 0 0 5px var(--m3d-focus-ring);
  }

  &:not([aria-disabled]):not([aria-busy]):active {
    transform: scale(var(--m3d-motion-press-scale));
    transition-duration: var(--m3d-motion-press-in);
  }
}

.theme--light .auth-button--primary:not([aria-disabled]) {
  background: color-mix(in srgb, var(--m3d-accent) 96%, black);
  color: white;
}

.auth-button--secondary {
  background: var(--m3d-fill);
  color: var(--m3d-text);

  &:hover {
    background: var(--m3d-fill-strong);
  }
}

.auth-button--quiet {
  padding: 0 8px;
  background: transparent;
  color: color-mix(in srgb, var(--m3d-accent-text) 80%, var(--m3d-text));

  &:hover {
    background: var(--m3d-hover);
  }
}

.auth-button--link {
  display: inline;
  width: auto;
  min-width: 0;
  height: auto;
  min-height: 24px;
  padding: 0;
  border-radius: 0;
  background: transparent;
  color: var(--m3d-accent-text);
  font: inherit;
  font-weight: 500;
}

.auth-button[aria-disabled] {
  background: var(--m3d-fill-2);
  color: var(--m3d-text-subtle);
  cursor: default;
}

.auth-button[aria-busy] {
  cursor: progress;
}

.auth-button__icon {
  display: inline-flex;
  width: 18px;
  height: 18px;

  ::v-deep svg {
    width: 100%;
    height: 100%;
  }
}

.auth-button__spinner {
  box-sizing: border-box;
  flex: 0 0 16px;
  height: 16px;
  border: 2px solid color-mix(in srgb, currentColor 40%, transparent);
  border-top-color: currentColor;
  border-radius: var(--m3d-radius-pill);
  animation: auth-button-spin 800ms linear infinite;
}

.auth-button__ellipsis {
  display: none;
}

@keyframes auth-button-spin {
  to { transform: rotate(1turn); }
}

@media (prefers-reduced-motion: reduce) {
  .auth-button {
    transition: none;

    &:not([aria-disabled]):not([aria-busy]):active {
      transform: none;
    }
  }

  .auth-button__spinner {
    display: none;
  }

  .auth-button__ellipsis {
    display: inline;
  }
}
</style>
