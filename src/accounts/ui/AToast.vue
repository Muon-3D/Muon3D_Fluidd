<template>
  <div
    v-if="items.length"
    class="a-toasts"
    aria-live="polite"
  >
    <div
      v-for="item in items"
      :key="item.id"
      class="a-toast"
      :class="`a-toast--${item.kind}`"
      :role="item.kind === 'error' ? 'alert' : 'status'"
    >
      <span
        class="a-toast__disc"
        aria-hidden="true"
      >
        <AIcon
          :name="iconOf(item.kind)"
          :size="14"
        />
      </span>
      <span class="a-toast__text">{{ item.text }}</span>
      <button
        type="button"
        class="a-toast__close"
        aria-label="Dismiss notification"
        @click="dismiss(item.id)"
      >
        <AIcon
          name="x"
          :size="14"
        />
      </button>
    </div>
  </div>
</template>

<script lang="ts">
import { computed, defineComponent } from 'vue'
import AIcon from './AIcon.vue'
import { dismissToast, toastState, type ToastItem } from './toast'

export default defineComponent({
  name: 'AToast',
  components: { AIcon },
  setup () {
    const items = computed(() => toastState.items)
    function iconOf (kind: ToastItem['kind']) {
      if (kind === 'success') return 'check'
      if (kind === 'warning' || kind === 'error') return 'triangle-alert'
      return 'info'
    }
    return { items, dismiss: dismissToast, iconOf }
  }
})
</script>

<style scoped>
.a-toasts {
  position: fixed;
  left: 50%;
  bottom: 24px;
  z-index: 70;
  transform: translateX(-50%);
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-width: calc(100vw - 32px);
}

.a-toast {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 48px;
  padding: 6px 8px 6px 12px;
  border-radius: 18px;
  background: var(--m3d-glass-thick);
  backdrop-filter: var(--m3d-glass-filter);
  box-shadow: var(--m3d-glass-rim), var(--m3d-glass-edge), var(--m3d-shadow-float);
  color: var(--m3d-text);
  font-size: 14px;
}

.a-toast__disc {
  display: grid;
  place-items: center;
  flex: none;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: var(--m3d-accent-soft);
  color: var(--m3d-accent-text);
}

.a-toast--success .a-toast__disc {
  background: color-mix(in srgb, var(--m3d-success) 16%, transparent);
  color: var(--m3d-success);
}

.a-toast--warning .a-toast__disc {
  background: color-mix(in srgb, var(--m3d-warning) 16%, transparent);
  color: var(--m3d-warning);
}

.a-toast--error .a-toast__disc {
  background: color-mix(in srgb, var(--m3d-danger) 16%, transparent);
  color: var(--m3d-danger);
}

.a-toast__text {
  line-height: 1.35;
}

.a-toast__close {
  display: grid;
  place-items: center;
  flex: none;
  width: 32px;
  height: 32px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--m3d-text-muted);
  cursor: pointer;
}

.a-toast__close:hover {
  background: var(--m3d-hover);
  color: var(--m3d-text);
}
</style>
