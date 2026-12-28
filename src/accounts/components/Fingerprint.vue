<template>
  <svg
    class="fingerprint"
    aria-hidden="true"
    width="92"
    height="103.04"
    viewBox="0 0 100 112"
    fill="none"
    stroke="currentColor"
    stroke-linecap="round"
    stroke-width="1.1"
  >
    <path
      d="M8 1h84"
      stroke-opacity=".6"
    />
    <path d="M44.6 62.4A5.7 7.0 0 1 1 55.4 62.4" />
    <path d="M40.5 63.8A10.0 12.2 0 1 1 59.6 63.6" />
    <path d="M36.3 64.8A14.3 17.4 0 0 1 41.6 45.9" />
    <path d="M44.9 43.8A14.3 17.4 0 0 1 58.0 45.6" />
    <path d="M60.5 48.2A14.3 17.4 0 0 1 63.8 64.2" />
    <path d="M32.0 65.5A18.5 22.6 0 0 1 49.5 37.4" />
    <path d="M53.6 37.8A18.5 22.6 0 0 1 68.2 64.3" />
    <path d="M27.7 65.8A22.8 27.8 0 1 1 72.6 63.9" />
    <path d="M23.4 65.7A27.1 33.0 0 0 1 48.8 27.0" />
    <path d="M56.0 27.8A27.1 33.0 0 0 1 77.0 62.9" />
    <path d="M19.0 65.3A31.3 38.2 0 1 1 81.3 61.3" />
    <path d="M14.6 64.5A35.6 43.4 0 1 1 85.6 59.2" />
    <path d="M10.2 63.4A39.9 48.6 0 0 1 27.7 19.7" />
    <path d="M35.8 14.6A39.9 48.6 0 0 1 67.5 16.3" />
    <path d="M73.4 20.7A39.9 48.6 0 0 1 89.8 56.6" />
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
}
</style>
