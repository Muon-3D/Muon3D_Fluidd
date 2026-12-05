<template>
  <div
    class="auth-step-label"
    role="group"
    :aria-label="`Step ${step} of ${total}: ${label}`"
  >
    <span aria-hidden="true">Layer {{ pad(step) }} / {{ pad(total) }} · {{ label }}</span>
  </div>
</template>

<script lang="ts">
import { defineComponent } from 'vue'

export default defineComponent({
  name: 'StepLabel',
  props: {
    step: { type: Number, required: true },
    total: { type: Number, required: true },
    label: { type: String, required: true }
  },
  methods: {
    pad (value: number) {
      return String(value).padStart(2, '0')
    }
  }
})
</script>
