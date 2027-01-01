<template>
  <button
    type="button"
    :aria-label="$slots.default ? undefined : 'Show password'"
    :aria-pressed="value ? 'true' : 'false'"
    @mousedown.prevent
    @click.stop="$emit('input', !value)"
  >
    <slot>
      <v-icon>{{ value ? '$eyeOff' : '$eye' }}</v-icon>
    </slot>
  </button>
</template>

<script lang="ts">
import Vue from 'vue'

export default Vue.extend({
  props: { value: Boolean }
})
</script>
