<template>
  <span
    v-if="entry.section !== 'foreign'"
    class="pstop-wrap"
  >
    <button
      type="button"
      class="pstop"
      :aria-label="`Emergency stop ${name}`"
      title="Emergency stop"
      :data-tid="`printer-stop-${printerKey}`"
      @click.stop.prevent="stop"
      @mousedown.stop
      @keydown.enter.stop
      @keydown.space.stop
    >
      STOP
    </button>
    <span
      v-if="failed"
      class="pstop__failed"
      role="alert"
      :data-tid="`stop-failed-${printerKey}`"
    >NOT stopped</span>
  </span>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import type { DirectoryEntry } from '@/services/muon-cloud/directory'
import { cardStopKey, pressCardStop } from '@/services/control/card-stop'
import { stopMarks } from '@/services/control/emergency-stop'

/**
 * The emergency stop on a printer's card or row (KAN-12733), as on the phone app. One press sends it: no question,
 * never disabled. StopNotice says within 2 s whether that printer confirmed it, and if it could not be reached,
 * to use its own screen or switch it off.
 */
@Component({})
export default class PrinterStop extends Vue {
  @Prop({ type: Object, required: true }) readonly entry!: DirectoryEntry
  @Prop({ type: String, required: true }) readonly name!: string
  @Prop({ type: String, default: '' }) readonly printerKey!: string

  get failed (): boolean {
    return !!stopMarks.failed[cardStopKey(this.entry)]
  }

  stop () {
    return pressCardStop(this.entry, this.name, this.$store)
  }
}
</script>

<style lang="scss" scoped>
  // Red in every theme and state, never greyed: the one button that must always look pressable.
  .pstop-wrap {
    position: relative;
    z-index: 3;
    display: inline-flex;
    flex: none;
    gap: 6px;
    align-items: center;
  }

  .pstop__failed {
    padding: 4px 8px;
    border-radius: var(--m3d-radius-pill);
    background: var(--m3d-surface);
    color: var(--m3d-danger);
    font-size: 12px;
    font-weight: 700;
    white-space: nowrap;
  }

  .pstop {
    flex: none;
    min-width: 56px;
    height: 32px;
    padding: 0 12px;
    border-radius: var(--m3d-radius-pill);
    background: var(--m3d-estop, #e0241f);
    color: #fff;
    font-size: 12px;
    font-weight: 700;
    letter-spacing: 0.06em;
  }

  .pstop:focus-visible { outline: 3px solid var(--m3d-focus-ring); outline-offset: 2px; }

  @media (max-width: 599px) {
    .pstop { height: 44px; }
  }
</style>
