<template>
  <div
    v-if="shows"
    class="held-bar"
    role="status"
    data-tid="held-print-bar"
  >
    <span>{{ asks ? 'A print is waiting for an answer: is the plate empty?' : 'A print is waiting for something to be fitted.' }}</span>
    <button
      type="button"
      class="cbtn cbtn--ghost"
      data-tid="held-print-show"
      @click="show"
    >
      Show
    </button>
  </div>
</template>

<script lang="ts">
import { Component, Vue } from 'vue-property-decorator'
import { partsGate } from '@/services/setup-anim/gate'
import { holdKey, holdsPrint, questionOf } from '@/services/setup-anim/question'

/** The way back to the pop-up of a print the printer is holding, once somebody closed it (KAN-13018). On Overview and Control. */
@Component
export default class HeldPrintBar extends Vue {
  get status (): unknown {
    return this.$store.state.printer.printer
  }

  get shows (): boolean {
    return holdsPrint(this.status) && partsGate.closedHold === holdKey(this.status)
  }

  get asks (): boolean {
    return !!questionOf(this.status)
  }

  show () {
    partsGate.closedHold = ''
  }
}
</script>

<style lang="scss" scoped>
.held-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 16px;
  margin-bottom: 16px;
  padding: 10px 16px;
  border-radius: 16px;
  background: var(--m3d-surface);
  color: var(--m3d-text);
  font-size: 14px;
}
</style>
