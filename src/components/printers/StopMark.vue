<template>
  <span
    v-if="entry && entry.section !== 'foreign' && (stopped || failed)"
    class="stop-mark"
    :class="{ 'stop-mark--stopped': !failed }"
    :role="failed ? 'alert' : 'status'"
    :data-tid="`stop-${failed ? 'failed' : 'done'}-${printerKey}`"
  >{{ failed ? 'NOT confirmed' : 'Stopped' }}</span>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import type { DirectoryEntry } from '@/services/muon-cloud/directory'
import { cardStopKey } from '@/services/control/card-stop'
import { stopMarks } from '@/services/control/emergency-stop'

/**
 * What became of the stop sent from this printer's menu (KAN-12733, KAN-12956). The notice follows only the last press,
 * so each card keeps its own outcome: a stop that failed is never lost behind the next one. Nothing until a press.
 */
@Component({})
export default class StopMark extends Vue {
  @Prop({ type: Object, default: null }) readonly entry!: DirectoryEntry | null
  @Prop({ type: String, default: '' }) readonly printerKey!: string

  get stopped (): boolean {
    return !!this.entry && !!stopMarks.stopped[cardStopKey(this.entry)]
  }

  get failed (): boolean {
    return !!this.entry && !!stopMarks.failed[cardStopKey(this.entry)]
  }
}
</script>

<style lang="scss" scoped>
  .stop-mark {
    position: relative;
    z-index: 3;
    display: inline-block;
    padding: 4px 8px;
    border-radius: var(--m3d-radius-pill);
    background: var(--m3d-surface);
    color: var(--m3d-danger);
    font-size: 12px;
    font-weight: 700;
    white-space: nowrap;
  }

  .stop-mark--stopped { color: var(--m3d-success); }
</style>
