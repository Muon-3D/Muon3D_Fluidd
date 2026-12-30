<template>
  <div
    v-if="!isPick"
    :class="cards ? 'printers__grid printers__grid--card' : 'rows rows--found'"
    data-tid="found-list"
  >
    <div
      v-for="tile in tiles"
      :key="tile.key"
      :class="cards ? 'nearby-card' : 'row'"
      :data-tid="`found-${tile.key}`"
    >
      <printer-still v-if="cards" />
      <span
        v-else
        class="row__icon"
        :class="{ 'row__icon--accent': tile.state === 'new' }"
      >
        <frame-icon :name="tile.entry.nearby && !tile.entry.host ? 'bt' : 'wifi'" />
      </span>
      <div class="row__text">
        <span class="row__title">{{ tile.name }}</span>
        <span
          v-for="line in tile.heaterLines"
          :key="line"
          class="heater-line"
        >{{ line }}</span>
        <span class="row__sub mono">{{ host(tile) }}</span>
        <span
          v-if="about(tile)"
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
        @click="$emit('cancel', tile)"
      >
        Cancel
      </button>
      <div
        v-if="cards && tile.entry.nearby && !tile.entry.host"
        class="nearby-card__status"
      >
        <tone-pill :tone="tile.state === 'new' ? 'ok' : tile.tone">
          {{ tile.state === 'new' ? 'Ready' : tile.label }}
        </tone-pill>
        <route-icons
          facts="bluetooth-only"
          :printer-key="tile.key"
        />
      </div>
      <tone-pill
        v-else-if="tile.state !== 'new' && tile.state !== 'ready' && tile.state !== 'unconfirmed'"
        :tone="tile.tone"
      >
        {{ tile.label }}
      </tone-pill>
      <button
        v-for="a in beside(tile)"
        :key="a.id"
        type="button"
        class="btn btn--sm"
        :disabled="a.disabled"
        :data-tid="`found-${a.id}`"
        @click="$emit('action', tile, a.id)"
      >
        {{ a.label }}
      </button>
      <button
        v-if="showPrimary(tile)"
        type="button"
        class="btn btn--sm btn--primary"
        :disabled="busyKey === tile.key || primary(tile).disabled"
        :data-tid="`found-${primary(tile).id}`"
        @click="$emit('action', tile, primary(tile).id)"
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
      <stop-mark
        :entry="tile.entry"
        :printer-key="tile.key"
      />
      <tile-actions
        button-class="icon-btn"
        :entry="tile.entry"
        :name="tile.name"
        :actions="inMenu(tile)"
        @action="$emit('action', tile, $event)"
      />
      <new-key-note
        v-if="tile.entry.older"
        :short="!cards"
        :entry="tile.entry"
      />
    </div>
  </div>
  <div
    v-else
    class="rows"
    data-tid="found-list"
  >
    <div
      v-for="tile in tiles"
      :key="tile.key"
      class="row row--pick-item"
      :class="{
        'row--selected': isSelected(tile.key),
        'row--disabled': !pickOf(tile).ok,
        'row--noted': !!tile.entry.older
      }"
      :data-tid="`found-${tile.key}`"
    >
      <div
        class="row__pick"
        role="checkbox"
        :aria-checked="isSelected(tile.key) ? 'true' : 'false'"
        :aria-disabled="!pickOf(tile).ok ? 'true' : undefined"
        tabindex="0"
        data-tid="found-checkbox"
        @click="onRowClick(tile)"
        @keydown="onRowKeydown(tile, $event)"
      >
        <span
          class="row__icon"
          :class="{ 'row__icon--accent': tile.state === 'new' }"
        >
          <frame-icon name="wifi" />
        </span>
        <div class="row__text">
          <span class="row__title">{{ tile.name }}</span>
          <span
            v-for="line in tile.heaterLines"
            :key="line"
            class="heater-line"
          >{{ line }}</span>
          <span class="row__sub mono">{{ host(tile) }}</span>
          <span
            v-if="pickOf(tile).reason"
            class="row__sub"
            data-tid="found-disabled-reason"
          >{{ pickOf(tile).reason }}</span>
          <span
            v-else-if="about(tile)"
            class="row__sub"
          >{{ about(tile) }}</span>
          <span
            v-if="pickOf(tile).ok && warningOf(tile)"
            class="row__sub tone--warn"
            data-tid="tile-warning"
          >{{ warningOf(tile) }}</span>
          <span
            v-if="steps(tile)"
            class="row__sub"
            :data-tid="`found-steps-${tile.key}`"
            role="status"
          >Connecting over Bluetooth… {{ steps(tile) }}</span>
        </div>
        <tone-pill
          v-if="tile.state !== 'new' && tile.state !== 'ready' && tile.state !== 'unconfirmed'"
          :tone="tile.tone"
        >
          {{ tile.label }}
        </tone-pill>
        <span
          v-if="pickOf(tile).ok"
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
      <button
        v-if="steps(tile)"
        type="button"
        class="btn btn--sm"
        data-tid="found-cancel"
        @click="$emit('cancel', tile)"
      >
        Cancel
      </button>
      <button
        v-for="a in beside(tile)"
        :key="a.id"
        type="button"
        class="btn btn--sm"
        :disabled="a.disabled"
        :data-tid="`found-${a.id}`"
        @click="$emit('action', tile, a.id)"
      >
        {{ a.label }}
      </button>
      <button
        v-if="showPrimary(tile)"
        type="button"
        class="btn btn--sm btn--primary"
        :disabled="busyKey === tile.key || primary(tile).disabled"
        :data-tid="`found-${primary(tile).id}`"
        @click="$emit('action', tile, primary(tile).id)"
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
      <new-key-note
        v-if="tile.entry.older"
        short
        :entry="tile.entry"
      />
    </div>
  </div>
</template>

<script lang="ts">
import { namesAnotherAccount } from '@/services/muon-cloud/just-unlinked'
import { Component, Prop, Vue } from 'vue-property-decorator'
import type { CardAction } from '@/services/muon-cloud/directory'
import type { PrinterTile } from '@/services/printers-page/model'
import { pickable, type PickIntent, type Pickability } from '@/services/printers-page/pick'
import RouteIcons from './RouteIcons.vue'
import PrinterStill from './PrinterStill.vue'
import TonePill from './TonePill.vue'
import TileActions from './TileActions.vue'
import NewKeyNote from './NewKeyNote.vue'
import StopMark from './StopMark.vue'

/**
 * Printers found on this network that are not yours yet: one row each, with
 * the one thing to do with it on the row (Open, Set up, What is this?),
 * and the rest beside it. The page hides the whole list when nothing is found.
 */
@Component({ components: { NewKeyNote, TonePill, PrinterStill, RouteIcons, TileActions, StopMark } })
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

  @Prop({ type: Function, default: null })
  readonly pickabilityFor!: ((tile: PrinterTile) => Pickability) | null

  @Prop({ type: Function, default: null })
  readonly warningFor!: ((tile: PrinterTile) => string | null) | null

  @Prop({ type: Boolean }) readonly cards!: boolean

  get isPick (): boolean {
    return this.mode === 'pick'
  }

  pickOf (tile: PrinterTile): Pickability {
    return this.pickabilityFor ? this.pickabilityFor(tile) : pickable(tile, this.intent)
  }

  warningOf (tile: PrinterTile): string | null {
    return this.warningFor ? this.warningFor(tile) : null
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
      event.preventDefault()
      this.onRowClick(tile)
    } else if (event.key === ' ' || event.key === 'Spacebar' || event.keyCode === 32) {
      event.preventDefault()
      this.onRowClick(tile)
    }
  }

  host (tile: PrinterTile): string {
    if (tile.state === 'unconfirmed') return ''
    return tile.entry.lan?.host ?? tile.entry.host ?? ''
  }

  /** An action with no id when the printer offers nothing to do. */
  primary (tile: PrinterTile): CardAction {
    if (tile.entry.row?.action === 'set-up' && tile.entry.row.checkFirst) return { id: 'set-up', label: 'Connect over Bluetooth', icon: '$bluetooth' }
    if (tile.state === 'new' && (tile.entry.row?.cloudId || tile.entry.row?.lan?.endpointId)) return { id: 'set-up', label: 'Set up', icon: '' }
    if (tile.state === 'new') return { id: 'set-up', label: this.cards ? 'Set up Wi-Fi' : 'Set it up', icon: '' }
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

  /** One button for a printer that is new, or not known to be anything else. */
  beside (tile: PrinterTile): CardAction[] {
    return !this.isPick && (tile.state === 'new' || tile.entry.row?.checkFirst) ? [] : this.secondary(tile)
  }

  /** What else there is for it stands in its menu; for a new one it waits until it is set up. */
  inMenu (tile: PrinterTile): CardAction[] {
    return !this.isPick && tile.state !== 'new' && tile.entry.row?.checkFirst ? this.secondary(tile) : []
  }

  secondary (tile: PrinterTile): CardAction[] {
    // Never a second button that says what the main one says.
    const main = this.primary(tile).label
    const list = this.actionsFor(tile).filter(a => a.id !== 'connect' && a.label !== main)
    if (!this.isPick) return list
    return list.filter(a => a.id === 'ask' || a.id === 'connect-bluetooth')
  }

  about (tile: PrinterTile): string {
    if (tile.state === 'unconfirmed') return tile.label
    if (tile.state === 'new') return 'Not set up yet. Setup takes a few minutes: Wi-Fi, a name and a test print.'
    if (namesAnotherAccount(tile.entry)) return 'Linked to another account. Use it on this network, or ask its owner to share it.'
    if (tile.state === 'locked') return 'It wants to know who you are before it lets this browser in.'
    return tile.entry.detail
  }
}
</script>

<style lang="scss" scoped>
  .nearby-card__status { display: flex; align-items: center; justify-content: space-between; }
  // Keep the setup button tappable while the Bluetooth tooltip is open.
  html[data-m3d-style='glass'] .nearby-card__status ::v-deep .route-tooltip.v-tooltip__content {
    inset-block-start: auto;
    inset-block-end: 100%;
  }

  .nearby-card {
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-width: 0;
    padding: 8px 8px 16px;
    background: var(--m3d-surface);
    border-radius: var(--m3d-radius-md);

    .row__text { display: grid; gap: 4px; padding: 0 8px; }
    .row__title { font-weight: 600; }
    .row__sub { color: var(--m3d-text-muted); }
  }

  // The three dots stand at the end of the row, as in every other list, also where the buttons wrap: a menu beside them
  // then lies over no other printer's.
  .rows ::v-deep .printer-more { margin-left: auto; }

  .row__pick {
    display: flex;
    flex: 1 1 0;
    align-items: center;
    gap: 14px;
    min-width: 0;
    cursor: pointer;

    &:focus-visible {
      outline: 2px solid var(--m3d-accent);
      outline-offset: 2px;
      border-radius: 10px;
    }
  }

  .row--selected {
    background: var(--m3d-accent-soft);
    box-shadow: inset 3px 0 0 0 var(--m3d-accent);
  }

  .row--disabled {
    .nearby-card {
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-width: 0;
    padding: 8px 8px 16px;
    background: var(--m3d-surface);
    border-radius: var(--m3d-radius-md);

    .row__text { display: grid; gap: 4px; padding: 0 8px; }
    .row__title { font-weight: 600; }
    .row__sub { color: var(--m3d-text-muted); }
  }

  .row__pick {
      cursor: default;
    }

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
  .heater-line { display: block; font-size: 12px; white-space: normal; overflow-wrap: anywhere; }
</style>
