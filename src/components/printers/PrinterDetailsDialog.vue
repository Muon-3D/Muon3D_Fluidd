<template>
  <m3-dialog
    :value="true"
    title="Printer details"
    data-tid="printer-details"
    @close="$emit('close')"
  >
    <dl class="printer-details">
      <template v-for="(value, label) in fields">
        <dt :key="label">
          {{ label }}
        </dt>
        <dd :key="label + '-value'">
          {{ value || 'Unknown' }}
        </dd>
      </template>
    </dl>
    <printer-stop
      :printing="tile.state === 'printing' || tile.state === 'paused'"
      :entry="tile.entry"
      :name="tile.name"
      :printer-key="`details-${tile.key}`"
    />
  </m3-dialog>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import M3Dialog from '@/components/ui/M3Dialog.vue'
import PrinterStop from './PrinterStop.vue'
import type { PrinterTile } from '@/services/printers-page/model'
import { formatLastSeenAge, lastSeenSeconds } from '@/services/printers-page/grid'

@Component({ components: { M3Dialog, PrinterStop } })
export default class PrinterDetailsDialog extends Vue {
  @Prop({ type: Object, required: true }) readonly tile!: PrinterTile

  /** Only customer-facing fields from the selected tile. Opening Details never connects. */
  get fields () {
    const { name, suffix, entry } = this.tile
    const { cloud, beside, nearby } = entry
    const sources = []
    // A cloud discovery can supply a cached host without a local answer.
    if (entry.lan || entry.active === 'local') sources.push('Local network')
    if (nearby || entry.route === 'bluetooth') sources.push('Bluetooth')
    if (cloud) sources.push(cloud.shared ? 'Shared with you' : 'Muon3D account')
    if (!sources.length && entry.saved.length) sources.push('Saved in this browser')
    const seen = Math.max(lastSeenSeconds(this.tile), (nearby?.heardAt || 0) / 1000)
    return {
      Name: [name, suffix].filter(Boolean).join(' · '),
      Model: cloud?.model?.trim() || beside?.model?.trim(),
      Status: entry.section === 'found' ? 'Nearby, not saved' : 'Saved',
      'Last seen': Number.isFinite(seen) ? formatLastSeenAge(seen) : null,
      'Found via': sources.join(', '),
      Firmware: cloud?.version?.trim()
    }
  }
}
</script>

<style lang="scss" scoped>
.printer-details {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 12px 24px;

  dt { color: var(--m3d-text-muted); }
  dd { margin: 0; overflow-wrap: anywhere; }
}
</style>
