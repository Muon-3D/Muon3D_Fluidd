<template>
  <button
    type="button"
    role="switch"
    class="a-switch"
    :class="{ 'a-switch--on': value, 'a-switch--disabled': effectiveDisabled, 'a-switch--pending': pending }"
    :aria-checked="value ? 'true' : 'false'"
    :aria-disabled="effectiveDisabled ? 'true' : undefined"
    :aria-label="label"
    :aria-describedby="offlineDescribedBy"
    @click="toggle"
  >
    <span
      class="a-switch__knob"
      aria-hidden="true"
    />
  </button>
</template>

<script lang="ts">
import { computed, defineComponent, inject, ref, type Ref } from 'vue'

export default defineComponent({
  name: 'ASwitch',
  props: {
    value: Boolean,
    label: { type: String, required: true },
    disabled: Boolean,
    pending: Boolean,
    write: Boolean
  },
  emits: ['input'],
  setup (props, { emit }) {
    const writesBlocked = inject<Ref<boolean>>('acctWritesBlocked', ref(false))
    const effectiveDisabled = computed(() => props.disabled || props.pending || (props.write && writesBlocked.value))
    const offlineDescribedBy = computed(() => (props.write && writesBlocked.value ? 'acct-offline-banner' : undefined))

    function toggle () {
      if (effectiveDisabled.value) return
      emit('input', !props.value)
    }

    return { effectiveDisabled, offlineDescribedBy, toggle }
  }
})
</script>

<style scoped>
.a-switch {
  position: relative;
  display: inline-flex;
  flex: none;
  align-items: center;
  width: 44px;
  height: 26px;
  padding: 2px;
  border: 0;
  border-radius: var(--m3d-radius-pill);
  background: var(--m3d-switch-off);
  cursor: pointer;
  transition: background-color var(--m3d-motion-fast) var(--m3d-ease-standard);
}

.a-switch--on {
  background: var(--m3d-accent);
}

.a-switch--disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.a-switch:focus-visible {
  outline: none;
  box-shadow: 0 0 0 2px var(--m3d-bg), 0 0 0 5px var(--m3d-focus-ring);
}

.a-switch__knob {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: rgb(255 255 255);
  box-shadow: 0 1px 3px rgb(0 0 0 / 30%);
  transform: translateX(0);
  transition: transform var(--m3d-motion-fast) var(--m3d-ease-standard), opacity var(--m3d-motion-fast) var(--m3d-ease-standard);
}

.a-switch--on .a-switch__knob {
  transform: translateX(18px);
}

.a-switch--pending .a-switch__knob {
  opacity: 0.6;
}

@media (prefers-reduced-motion: reduce) {
  .a-switch__knob {
    transition: opacity var(--m3d-motion-fast) var(--m3d-ease-standard);
  }
}
</style>
