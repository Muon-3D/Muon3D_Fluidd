<template>
  <svg
    class="fingerprint"
    aria-hidden="true"
    width="92"
    height="92"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-linecap="round"
    stroke-linejoin="round"
  >
    <path
      vector-effect="non-scaling-stroke"
      d="M2 12a10 10 0 0 1 18-6m1.4 3a10 10 0 0 1 .6 3v2M2 16v-1m2 5c0-2 2-4 2-8a6 6 0 0 1 10-4.5m2 3q0 1 0 2.5c0 4-1 7-2 9m5-4-.5 2M8 20c1-3 2-5 2-8a2 2 0 0 1 4 0c0 4-1 7-2 10M6.5 22l.5-1"
    />
  </svg>
</template>

<script lang="ts">
import { defineComponent } from 'vue'

export default defineComponent({ name: 'AuthFingerprint' })
</script>

<style scoped>
.fingerprint {
  margin: 4px 0 6px;
  color: var(--m3d-accent);
  stroke-width: 1px;
}
</style>
