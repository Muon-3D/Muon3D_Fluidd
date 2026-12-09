<template>
  <span
    class="a-pill"
    :class="`a-pill--${kind}`"
  >
    <span
      class="a-pill__dot"
      aria-hidden="true"
    />
    <span>{{ text }}</span>
  </span>
</template>

<script lang="ts">
import { computed, defineComponent, type PropType } from 'vue'
import type { PrinterPillKind } from '../services/account-models'

const LABELS: Record<PrinterPillKind, string> = {
  printing: 'Printing',
  paused: 'Paused',
  idle: 'Idle',
  error: 'Needs attention',
  offline: 'Offline',
  unknown: 'Unknown'
}

export default defineComponent({
  name: 'AStatePill',
  props: {
    kind: { type: String as PropType<PrinterPillKind>, required: true },
    label: { type: String, default: '' }
  },
  setup (props) {
    const text = computed(() => props.label || LABELS[props.kind] || 'Unknown')
    return { text }
  }
})
</script>

<style scoped>
.a-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 22px;
  padding: 0 8px;
  border-radius: var(--m3d-radius-pill);
  font: 600 12px / 1 var(--m3d-font-sans);
  white-space: nowrap;
}

.a-pill__dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
}

.a-pill--printing {
  background: var(--m3d-accent-soft);
  color: var(--m3d-accent-text);
}

.a-pill--paused {
  background: color-mix(in srgb, var(--m3d-warning) 12%, transparent);
  color: var(--m3d-warning);
}

.a-pill--idle {
  background: color-mix(in srgb, var(--m3d-success) 11%, transparent);
  /* the plain success green is 3.9:1 on its own tint at 12px; nudged toward the page text it clears 4.5:1 */
  color: color-mix(in srgb, var(--m3d-success) 72%, var(--m3d-text));
}

.a-pill--error {
  background: color-mix(in srgb, var(--m3d-danger) 11%, transparent);
  color: var(--m3d-danger);
}

.a-pill--offline,
.a-pill--unknown {
  background: var(--m3d-surface-2);
  color: var(--m3d-text-muted);
}
</style>
