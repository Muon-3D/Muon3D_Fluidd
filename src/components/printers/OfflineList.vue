<template>
  <div
    v-if="mode !== 'pick'"
    class="rows rows--dim"
    data-tid="offline-list"
  >
    <div
      v-for="tile in tiles"
      :key="tile.key"
      class="row"
    >
      <span class="row__icon"><frame-icon name="printer" /></span>
      <div class="row__text">
        <span class="row__title">{{ tile.name }}</span>
        <span
          v-for="line in tile.heaterLines"
          :key="line"
          class="heater-line"
        >{{ line }}</span>
        <span
          class="row__sub"
          data-tid="offline-reason"
        >{{ reason(tile) }} · Is it switched on and on Wi-Fi?</span>
      </div>
      <tone-pill tone="err">
        Offline
      </tone-pill>
      <div class="row__end">
        <tile-actions
          button-class="icon-btn"
          :entry="tile.entry"
          :name="tile.name"
          :actions="actionsFor(tile)"
          @action="$emit('action', tile, $event)"
        />
        <stop-mark
          :entry="tile.entry"
          :printer-key="tile.key"
        />
      </div>
    </div>
  </div>
  <div
    v-else
    class="rows rows--dim"
    data-tid="offline-list"
  >
    <div
      v-for="tile in tiles"
      :key="tile.key"
      class="row"
      :data-tid="`offline-${tile.key}`"
    >
      <div
        class="row__pick"
        role="checkbox"
        aria-checked="false"
        aria-disabled="true"
        tabindex="0"
        data-tid="offline-checkbox"
        @keydown.space.prevent
        @keydown.enter.prevent
      >
        <span class="row__icon"><frame-icon name="printer" /></span>
        <div class="row__text">
          <span class="row__title">{{ tile.name }}</span>
          <span
            v-for="line in tile.heaterLines"
            :key="line"
            class="heater-line"
          >{{ line }}</span>
          <span
            class="row__sub"
            data-tid="offline-reason"
          >{{ reason(tile) }} · Is it switched on and on Wi-Fi?</span>
        </div>
        <tone-pill tone="err">
          Offline
        </tone-pill>
      </div>
    </div>
  </div>
</template>

<script lang="ts">
import { lastSeenSeconds } from '@/services/printers-page/grid'
import { Component, Prop, Vue } from 'vue-property-decorator'
import type { CardAction } from '@/services/muon-cloud/directory'
import type { PrinterTile } from '@/services/printers-page/model'
import TonePill from './TonePill.vue'
import TileActions from './TileActions.vue'
import StopMark from './StopMark.vue'

/** Printers that are not answering: last, dimmed, with the reason and what can still be done. */
@Component({ components: { TonePill, TileActions, StopMark } })
export default class OfflineList extends Vue {
  @Prop({ type: Array, required: true })
  readonly tiles!: PrinterTile[]

  @Prop({ type: Function, required: true })
  readonly actionsFor!: (tile: PrinterTile) => CardAction[]

  @Prop({ type: String, default: 'open' })
  readonly mode!: 'open' | 'pick'

  /** "Last seen 3d ago" when the console knows, else what the page knows. */
  reason (tile: PrinterTile): string {
    const seen = lastSeenSeconds(tile)
    const group = tile.groupName ? ` · ${tile.groupName}` : ''
    if (tile.stale) return tile.label + group
    if (seen && seen > 0) return `Last seen ${this.ago(Date.now() / 1000 - seen)}${group}`
    return `${tile.detail}${group}`
  }

  ago (seconds: number): string {
    const minutes = Math.max(1, Math.round(seconds / 60))
    if (minutes < 60) return `${minutes}m ago`
    const hours = Math.round(minutes / 60)
    if (hours < 48) return `${hours}h ago`
    return `${Math.round(hours / 24)} days ago`
  }
}
</script>

<style lang="scss" scoped>
  .row__end {
    display: flex;
    flex: none;
    flex-direction: row-reverse;
    gap: 8px;
    align-items: center;
  }

  // Narrow: the name must be read, so what became of a stop goes under ⋯ (KAN-12956).
  @media (max-width: 1099px) {
    .rows--dim .row > .tone-pill,
    .rows--dim .row__icon { display: none; }
    .row__end { flex-direction: column; gap: 2px; }
  }

  .rows--dim .row__icon,
  .rows--dim .row__text {
    opacity: 0.6;
  }

  .row__pick {
    display: flex;
    flex: 1 1 0;
    align-items: center;
    gap: 14px;
    min-width: 0;
    cursor: default;

    &:focus-visible {
      outline: 2px solid var(--m3d-accent);
      outline-offset: 2px;
      border-radius: 10px;
    }
  }
  .heater-line { display: block; font-size: 12px; white-space: normal; overflow-wrap: anywhere; }
</style>
