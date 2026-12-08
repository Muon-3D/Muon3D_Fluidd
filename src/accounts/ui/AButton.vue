<template>
  <a
    v-if="href"
    class="a-btn"
    :class="classes"
    :href="effectiveDisabled ? undefined : href"
    :target="external ? '_blank' : undefined"
    :rel="external ? 'noopener' : undefined"
    :aria-disabled="effectiveDisabled ? 'true' : undefined"
    :aria-describedby="offlineDescribedBy"
    @click="onClick"
  >
    <AIcon
      v-if="icon"
      :name="icon"
      :size="size === 'sm' ? 15 : 17"
    />
    <slot />
    <template v-if="external">
      <AIcon
        name="external-link"
        :size="13"
      />
      <span class="a-sr"> (opens in a new tab)</span>
    </template>
  </a>
  <button
    v-else
    :type="type"
    class="a-btn"
    :class="classes"
    :aria-disabled="effectiveDisabled ? 'true' : undefined"
    :aria-busy="loading ? 'true' : undefined"
    :aria-describedby="offlineDescribedBy"
    @click="onClick"
  >
    <span
      v-if="loading"
      class="a-btn__spin"
      aria-hidden="true"
    />
    <AIcon
      v-else-if="icon"
      :name="icon"
      :size="size === 'sm' ? 15 : 17"
    />
    <slot />
  </button>
</template>

<script lang="ts">
import { computed, defineComponent, inject, ref, type PropType, type Ref } from 'vue'
import AIcon from './AIcon.vue'

export default defineComponent({
  name: 'AButton',
  components: { AIcon },
  props: {
    variant: { type: String as PropType<'primary' | 'secondary' | 'danger' | 'ghost' | 'text'>, default: 'secondary' },
    size: { type: String as PropType<'md' | 'sm'>, default: 'md' },
    type: { type: String as PropType<'button' | 'submit' | 'reset'>, default: 'button' },
    icon: { type: String, default: '' },
    href: { type: String, default: '' },
    external: Boolean,
    loading: Boolean,
    disabled: Boolean,
    write: Boolean
  },
  emits: ['click'],
  setup (props, { emit }) {
    const writesBlocked = inject<Ref<boolean>>('acctWritesBlocked', ref(false))
    const effectiveDisabled = computed(() => props.disabled || (props.write && writesBlocked.value))
    const offlineDescribedBy = computed(() => (props.write && writesBlocked.value ? 'acct-offline-banner' : undefined))
    const classes = computed(() => [
      `a-btn--${props.variant}`,
      `a-btn--${props.size}`,
      { 'a-btn--disabled': effectiveDisabled.value }
    ])

    function onClick (event: MouseEvent) {
      if (effectiveDisabled.value || props.loading) {
        event.preventDefault()
        event.stopPropagation()
        return
      }
      emit('click', event)
    }

    return { effectiveDisabled, offlineDescribedBy, classes, onClick }
  }
})
</script>

<style scoped>
.a-btn {
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  height: 40px;
  padding: 0 16px;
  border: 0;
  border-radius: var(--m3d-radius-pill);
  font: 600 14px / 1 var(--m3d-font-sans);
  text-decoration: none;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color var(--m3d-motion-fast) var(--m3d-ease-standard), transform var(--m3d-motion-press-out) var(--m3d-ease-standard);
}

.a-btn--sm {
  height: 32px;
  padding: 0 12px;
  font-size: 13px;
}

.a-btn--primary {
  background: var(--m3d-accent);
  color: var(--m3d-on-accent);
}

.a-btn--secondary {
  background: var(--m3d-fill);
  color: var(--m3d-text);
}

.a-btn--secondary:hover:not(.a-btn--disabled) {
  background: var(--m3d-fill-strong);
}

.a-btn--danger {
  /* A 16% tint put the danger text at 4.0 to 4.2:1 (needs 4.5:1 at 13px): a lighter tint and a text colour nudged toward the page text clear it in both themes. */
  background: color-mix(in srgb, var(--m3d-danger) 8%, transparent);
  color: color-mix(in srgb, var(--m3d-danger) 88%, var(--m3d-text));
}

.a-btn--danger:hover:not(.a-btn--disabled) {
  background: color-mix(in srgb, var(--m3d-danger) 14%, transparent);
}

.a-btn--ghost {
  background: transparent;
  color: var(--m3d-text-muted);
}

.a-btn--ghost:hover:not(.a-btn--disabled) {
  background: var(--m3d-hover);
  color: var(--m3d-text);
}

.a-btn--text {
  padding: 0 8px;
  background: transparent;
  color: var(--m3d-accent-text);
}

.a-btn--text:hover:not(.a-btn--disabled) {
  background: var(--m3d-hover);
}

.a-btn:focus-visible {
  outline: none;
  box-shadow: 0 0 0 2px var(--m3d-bg), 0 0 0 5px var(--m3d-focus-ring);
}

.a-btn:active:not(.a-btn--disabled) {
  transform: scale(0.95);
  transition-duration: 80ms;
}

.a-btn--disabled {
  background: var(--m3d-fill-2);
  color: var(--m3d-text-subtle);
  cursor: not-allowed;
}

.a-btn--text.a-btn--disabled,
.a-btn--ghost.a-btn--disabled {
  background: transparent;
}

.a-btn__spin {
  width: 15px;
  height: 15px;
  border: 2px solid currentColor;
  border-right-color: transparent;
  border-radius: 50%;
  animation: a-spin 700ms linear infinite;
}

.a-sr {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}

@keyframes a-spin {
  to { transform: rotate(1turn); }
}

@media (prefers-reduced-motion: reduce) {
  .a-btn:active:not(.a-btn--disabled) {
    transform: none;
  }

  .a-btn__spin {
    animation: none;
  }
}
</style>
