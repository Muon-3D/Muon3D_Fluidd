<template>
  <p class="auth-step">
    <span aria-hidden="true">Layer 0{{ step }} / 03 · {{ name }}</span>
    <span class="auth-visually-hidden">Step {{ step }} of 3: {{ name }}</span>
  </p>
</template>

<script lang="ts">
import { defineComponent } from 'vue'

export default defineComponent({
  name: 'StepLabel',
  props: {
    step: { type: Number, required: true },
    name: { type: String, required: true }
  }
})
</script>

<style scoped>
.auth-step {
  margin: 0 0 -8px;
  color: var(--m3d-text-muted);
  font: 500 12px / 16px var(--m3d-font-mono);
  letter-spacing: 0;
}
</style>
