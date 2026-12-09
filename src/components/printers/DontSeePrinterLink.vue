<template>
  <button
    type="button"
    class="nosee"
    data-tid="dont-see-printer"
    aria-haspopup="dialog"
    @click="open"
  >
    Don’t see your printer?
  </button>
</template>

<script lang="ts">
import { Component, Vue } from 'vue-property-decorator'
import { EventBus } from '@/eventBus'

@Component
export default class DontSeePrinterLink extends Vue {
  open (event: MouseEvent) {
    EventBus.bus.$emit('find-printer', event.currentTarget)
  }
}
</script>

<style scoped>
.nosee {
  min-height: 24px;
  margin: 6px 24px 28px;
  padding: 0;
  color: var(--m3d-text-muted);
  font-size: 13px;
  font-weight: 500;
  text-decoration: underline;
  text-decoration-color: color-mix(in srgb, var(--m3d-text-muted) 40%, transparent);
  text-underline-offset: 3px;
}

.nosee:hover { color: var(--m3d-text); }

.nosee:focus-visible {
  outline: 3px solid var(--m3d-focus-ring);
  outline-offset: 2px;
}

@media (max-width: 599px) {
  .nosee { margin: 6px 12px 24px; }
}
</style>
