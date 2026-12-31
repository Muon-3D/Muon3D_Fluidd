<template>
  <button
    type="button"
    aria-label="Show password"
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
  props: { value: Boolean },
  watch: {
    // Safari keeps drawing a focused field as it was until the next key; laying it out again shows the change at once.
    async value () {
      await this.$nextTick()
      const el = document.activeElement as HTMLElement
      if (!el.dataset.wifiKey) return
      el.style.display = 'none'
      el.getBoundingClientRect()
      el.style.display = ''
    }
  }
})
</script>
