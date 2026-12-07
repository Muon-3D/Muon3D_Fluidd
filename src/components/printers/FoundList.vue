<template>
  <div
    class="rows"
    data-tid="found-list"
  >
    <div
      v-for="tile in tiles"
      :key="tile.key"
      class="row"
      :class="{
        'row--selectable': isPick,
        'row--selected': isPick && isSelected(tile.key),
        'row--disabled': isPick && !pickOf(tile).ok
      }"
      :role="isPick ? 'checkbox' : undefined"
      :aria-checked="isPick ? (isSelected(tile.key) ? 'true' : 'false') : undefined"
      :aria-disabled="isPick && !pickOf(tile).ok ? 'true' : undefined"
      :tabindex="isPick ? 0 : undefined"
      :data-tid="`found-${tile.key}`"
      @click="onRowClick(tile)"
      @keydown.self="onRowKeydown(tile, $event)"
    >
      <span
        class="row__icon"
        :class="{ 'row__icon--accent': tile.state === 'new' }"
      >
        <frame-icon name="wifi" />
      </span>
      <div class="row__text">
        <span class="row__title">{{ tile.name }}</span>
        <span class="row__sub mono">{{ host(tile) }}</span>
        <span
          v-if="isPick && pickOf(tile).reason"
          class="row__sub"
          data-tid="found-disabled-reason"
        >{{ pickOf(tile).reason }}</span>
        <span
          v-else-if="about(tile)"
          class="row__sub"
        >{{ about(tile) }}</span>
        <span
          v-if="steps(tile)"
          class="row__sub"
          :data-tid="`found-steps-${tile.key}`"
          role="status"
        >Connecting over Bluetooth… {{ steps(tile) }}</span>
      </div>
      <button
        v-if="steps(tile)"
        type="button"
        class="btn btn--sm"
        data-tid="found-cancel"
        @click.stop="$emit('cancel', tile)"
      >
        Cancel
      </button>
      <tone-pill
        v-if="tile.state !== 'new' && tile.state !== 'ready'"
        :tone="tile.tone"
      >
        {{ tile.label }}
      </tone-pill>
      <button
        v-for="a in secondary(tile)"
        :key="a.id"
        type="button"
        class="btn btn--sm"
        :disabled="a.disabled"
        :data-tid="`found-${a.id}`"
        @click.stop="$emit('action', tile, a.id)"
      >
        {{ a.label }}
      </button>
      <button
        v-if="showPrimary(tile)"
        type="button"
        class="btn btn--sm btn--primary"
        :disabled="busyKey === tile.key || primary(tile).disabled"
        :data-tid="`found-${primary(tile).id}`"
        @click.stop="$emit('action', tile, primary(tile).id)"
      >
        <v-progress-circular
          v-if="busyKey === tile.key"
          indeterminate
          size="14"
          width="2"
        />
        <frame-icon
          v-else-if="primary(tile).id === 'connect'"
          name="chevronRight"
          small
        />
        <v-icon
          v-else-if="primary(tile).id === 'pair-bluetooth' || primary(tile).icon === '$bluetooth'"
          small
        >
          $bluetooth
        </v-icon>
        {{ primary(tile).label }}
      </button>
      <span
        v-if="isPick && pickOf(tile).ok"
        class="row__check"
        :class="{ 'row__check--on': isSelected(tile.key) }"
        aria-hidden="true"
        data-tid="found-check"
      >
        <frame-icon
          v-if="isSelected(tile.key)"
          name="check"
          small
        />
      </span>
    </div>
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import type { CardAction } from '@/services/muon-cloud/directory'
import type { PrinterTile } from '@/services/printers-page/model'
import { pickable, type PickIntent, type Pickability } from '@/services/printers-page/pick'
import TonePill from './TonePill.vue'

/**
 * Printers found on this network that are not yours yet: one row each, with
 * the one thing to do with it on the row (Open, Set it up, What is this?),
 * and the rest beside it. The page hides the whole list when nothing is found.
 */
@Component({ components: { TonePill } })
export default class FoundList extends Vue {
  @Prop({ type: Array, required: true })
  readonly tiles!: PrinterTile[]

  /** The actions a printer offers, by tile. */
  @Prop({ type: Function, required: true })
  readonly actionsFor!: (tile: PrinterTile) => CardAction[]

  @Prop({ type: String, default: null })
  readonly busyKey!: string | null

  /** The Bluetooth connect steps for a tile, or null when it is not connecting that way. */
  @Prop({ type: Function, default: () => null })
  readonly stepsFor!: (tile: PrinterTile) => string | null

  @Prop({ type: String, default: 'open' })
  readonly mode!: 'open' | 'pick'

  @Prop({ type: Array, default: () => [] })
  readonly selected!: string[]

  @Prop({ type: String, default: 'print' })
  readonly intent!: PickIntent

  get isPick (): boolean {
    return this.mode === 'pick'
  }

  pickOf (tile: PrinterTile): Pickability {
    return pickable(tile, this.intent)
  }

  isSelected (key: string): boolean {
    return this.selected.includes(key)
  }

  onRowClick (tile: PrinterTile) {
    if (!this.isPick) return
    if (this.pickOf(tile).ok) this.$emit('toggle', tile.key)
  }

  onRowKeydown (tile: PrinterTile, event: KeyboardEvent) {
    if (!this.isPick) return
    if (event.key === 'Enter' || event.keyCode === 13) {
      this.onRowClick(tile)
    } else if (event.key === ' ' || event.key === 'Spacebar' || event.keyCode === 32) {
      event.preventDefault()
      this.onRowClick(tile)
    }
  }

  host (tile: PrinterTile): string {
    return tile.entry.lan?.host ?? tile.entry.host ?? ''
  }

  /** An action with no id when the printer offers nothing to do. */
  primary (tile: PrinterTile): CardAction {
    if (tile.entry.row?.action === 'set-up' && tile.entry.row.checkFirst) return { id: 'set-up', label: 'Connect over Bluetooth', icon: '$bluetooth' }
    if (tile.state === 'new') return { id: 'set-up', label: 'Set it up', icon: '' }
    if (tile.entry.row?.action === 'nearby-info') {
      // Set up already: this browser can pair with it over Bluetooth, signed in or not.
      return tile.entry.row.nearby?.endpointId
        ? { id: 'pair-bluetooth', label: 'Pair over Bluetooth', icon: '' }
        : { id: 'nearby-info', label: 'What is this?', icon: '' }
    }
    const open = this.actionsFor(tile).find(a => a.id === 'connect')
    return open ? { ...open, label: 'Open' } : { id: '', label: '', icon: '' }
  }

  showPrimary (tile: PrinterTile): boolean {
    const p = this.primary(tile)
    if (!p.id) return false
    if (this.isPick && p.id === 'connect') return false
    return true
  }

  /** The steps of a Bluetooth connect in flight on this row, the current one marked; null when none is. */
  steps (tile: PrinterTile): string | null {
    return this.busyKey === tile.key ? this.stepsFor(tile) : null
  }

  secondary (tile: PrinterTile): CardAction[] {
    const list = this.actionsFor(tile).filter(a => a.id !== 'connect')
    if (!this.isPick) return list
    return list.filter(a => a.id === 'ask' || a.id === 'connect-bluetooth')
  }

  about (tile: PrinterTile): string {
    if (tile.state === 'new') return 'Not set up yet. Setup takes a few minutes: Wi-Fi, a name and a test print.'
    if (tile.entry.linkedTo === 'other') return 'Linked to another account. Use it on this network, or ask its owner to share it.'
    if (tile.state === 'locked') return 'It wants to know who you are before it lets this browser in.'
    return tile.entry.detail
  }
}
</script>

<style lang="scss" scoped>
  .row--selectable {
    cursor: pointer;

    &:focus-visible {
      outline: 2px solid var(--m3d-accent);
      outline-offset: -2px;
    }
  }

  .row--selected {
    background: var(--m3d-accent-soft);
    box-shadow: inset 3px 0 0 0 var(--m3d-accent);
  }

  .row--disabled {
    cursor: default;

    .row__icon,
    .row__text {
      opacity: 0.6;
    }
  }

  .row__check {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    border: 2px solid var(--m3d-border-strong);
    border-radius: 8px;
    background: var(--m3d-surface);
    color: var(--m3d-on-accent, #00201e);
  }

  .row__check--on {
    border-color: var(--m3d-accent);
    background: var(--m3d-accent);
  }
</style>
