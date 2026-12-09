<template>
  <tr
    class="hrow"
    :class="{ 'hrow--menu': menuOpen }"
    :data-tid="`printer-tile-${tile.key}`"
    @click="onRowClick"
  >
    <td class="hrow__printer">
      <a
        class="hrow__link"
        :href="href"
        :aria-label="`Open ${tile.name}`"
        :data-tid="`home-card-open-${tile.key}`"
        @click="open"
        @keydown="onLinkKey"
      >
        <printer-still
          size="row"
          :offline="offline || noAccess"
          aria-hidden="true"
        />
        <span class="hrow__id">
          <b :title="tile.name">{{ tile.name }}</b>
          <span
            class="tile__detail"
            data-tid="card-detail"
            :title="routeDetail"
          >{{ routeDetail }}</span>
        </span>
      </a>
    </td>
    <td class="hrow__state">
      <tone-pill :tone="noAccess ? 'warn' : offline ? 'off' : tile.tone">
        {{ stateLabel }}
      </tone-pill>
    </td>
    <td
      class="hrow__job"
      :title="detail"
    >
      <v-progress-circular
        v-if="connecting"
        indeterminate
        size="11"
        width="2"
        data-tid="tile-connecting"
        aria-hidden="true"
      />
      {{ detail }}
    </td>
    <td class="hrow__progress">
      <span
        v-if="progress !== null"
        class="hrow__bar"
        :style="{ '--hrow-progress': progress / 100 }"
        role="img"
        :aria-label="`${progress}%`"
      />
      <template v-else>
        —
      </template>
    </td>
    <td class="hrow__left">
      <timer-pill
        v-if="secondsLeft !== null"
        plain
        :seconds-left="secondsLeft"
        :reported-at="reportedAt"
        :paused="tile.state === 'paused'"
      />
      <template v-else>
        –
      </template>
    </td>
    <td class="hrow__routes">
      <route-icons
        :facts="facts"
        :printer-key="tile.key"
      />
    </td>
    <td class="hrow__heat">
      <span
        v-for="heater in heaters"
        :key="heater.label"
        :title="`${heater.label}: ${heater.temperature} °C`"
        :style="{ '--hrow-heat': heater.fraction }"
      />
    </td>
    <td class="hrow__bench">
      {{ tile.groupName || '' }}
    </td>
    <td class="hrow__more">
      <button
        ref="more"
        type="button"
        aria-haspopup="menu"
        :aria-expanded="menuOpen ? 'true' : 'false'"
        :aria-label="`Options for ${tile.name}`"
        :data-tid="`home-card-more-${tile.key}`"
      >
        ⋯
      </button>
      <home-card-menu
        :value="menuOpen"
        :opener="opener"
        :name="tile.name"
        :context="context"
        @input="menuOpen = $event"
        v-on="menuListeners"
      />
      <rename-printer-dialog
        v-if="renameOpen"
        :value="true"
        :name="tile.entry.name"
        :printer-id="tile.entry.cloud?.id"
        :local-api-url="tile.entry.saved[0]?.apiUrl"
        @input="renameOpen = false"
        @saved="refresh"
      />
      <m3-dialog
        v-if="moveOpen"
        :value="true"
        title="Move to bench"
        @close="moveOpen = false"
      >
        <v-list dense>
          <v-list-item
            v-for="group in moveGroups"
            :key="group.id"
            @click="moveTo(group.id)"
          >
            {{ group.name }}
          </v-list-item>
        </v-list>
      </m3-dialog>
    </td>
  </tr>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import HomeCardMenu from './HomeCardMenu.vue'
import PrinterStill from './PrinterStill.vue'
import RouteIcons from './RouteIcons.vue'
import TimerPill from './TimerPill.vue'
import TonePill from './TonePill.vue'
import { HOME_CARD_ACTIONS, type HomeCardMenuAction, type HomeCardMenuActionId, type HomeCardMenuContext } from './home-card-menu'
import type { CardAction } from '@/services/muon-cloud/directory'
import type { ConnectionFacts } from '@/services/muon-cloud/connection-facts'
import { cloudState, refreshPrinters } from '@/services/muon-cloud/state'
import { heatFraction, NOZZLE_HEAT_MAX, PLATE_HEAT_MAX } from '@/services/printers-page/grid'
import type { PrinterTile, TileState } from '@/services/printers-page/model'

const LABELS: Partial<Record<TileState, string>> = {
  printing: 'Printing', paused: 'Paused', ready: 'Idle', error: 'Needs attention'
}

/** The route actions the printer's own menu offered before (Connect locally, over Muon3D, over Bluetooth), kept in the row's menu. */
const ROUTE_ICONS: Record<string, string> = {
  'connect-local': 'wifi', 'connect-cloud': 'cloud', 'connect-bluetooth': 'bt', 'retry-bluetooth': 'bt', link: 'link', ask: 'lock'
}
const ROW_ACTIONS: HomeCardMenuActionId[] = [...HOME_CARD_ACTIONS, 'connect-local', 'connect-cloud', 'retry-bluetooth']

/** One printer as a row of the home list (storyboard v3, frame 2.10): the same facts and the same ⋯ menu as its card. */
@Component({
  components: {
    HomeCardMenu,
    PrinterStill,
    RouteIcons,
    TimerPill,
    TonePill,
    RenamePrinterDialog: () => import('./RenamePrinterDialog.vue'),
    M3Dialog: () => import('@/components/ui/M3Dialog.vue')
  }
})
export default class HomeListRow extends Vue {
  @Prop({ type: Object, required: true }) readonly tile!: PrinterTile
  @Prop({ type: Object, required: true }) readonly facts!: ConnectionFacts
  @Prop({ type: Object, required: true }) readonly menuContext!: HomeCardMenuContext
  @Prop({ type: String, required: true }) readonly href!: string
  @Prop({ type: Boolean }) readonly busy!: boolean
  @Prop({ type: Boolean }) readonly canGroup!: boolean
  @Prop({ type: Boolean }) readonly offline!: boolean
  @Prop({ type: Boolean }) readonly noAccess!: boolean
  @Prop({ type: Number }) readonly reportedAt?: number
  /** What the printer's menu offers for it (the page's `actionsFor`): the route choices go into this row's ⋯ menu and run as they always did. */
  @Prop({ type: Array, default: () => [] }) readonly routeActions!: CardAction[]
  /** Passed by the page for every card; a row has no use for them. */
  @Prop({ type: Boolean }) readonly eager!: boolean
  @Prop({ type: Boolean }) readonly newlyFound!: boolean
  @Prop({ type: String }) readonly path?: string

  opener: HTMLButtonElement | null = null
  menuOpen = false
  moveOpen = false
  renameOpen = false

  mounted () {
    this.opener = this.$refs.more as HTMLButtonElement
  }

  get routeRows (): HomeCardMenuAction[] {
    return this.routeActions
      .filter(action => action.id in ROUTE_ICONS)
      .map(({ id, label, hint, disabled }) => ({ id: id as HomeCardMenuActionId, label, hint, disabled, icon: ROUTE_ICONS[id] }))
  }

  /** The card's menu, with the route choices in place of its own Bluetooth, link and ask rows. */
  get context (): HomeCardMenuContext {
    const own = (this.menuContext.printerActions ?? []).filter(action => !this.routeRows.some(row => row.id === action.id))
    return { ...this.menuContext, printerActions: [...own, ...this.routeRows] }
  }

  get menuListeners () {
    return Object.fromEntries(ROW_ACTIONS.map(action => [action, () => {
      if (this.routeRows.some(row => row.id === action)) {
        this.menuOpen = false
        this.$emit('route-action', action)
        return
      }
      if (action === 'connection') this.menuOpen = false
      if (action === 'rename') this.renameOpen = true
      else if (action === 'move' && this.canGroup && this.tile.entry.cloud) this.moveOpen = true
      else this.$emit('action', { id: action })
    }]))
  }

  get moveGroups () {
    return [{ id: 'ungrouped', name: 'Not in a group' }, ...cloudState.layout.groups]
  }

  moveTo (group: string) {
    this.$emit('action', { id: 'move', group })
    this.moveOpen = false
  }

  refresh () {
    refreshPrinters().catch(() => {})
  }

  get printing () {
    return !this.offline && !this.noAccess && (this.tile.state === 'printing' || this.tile.state === 'paused')
  }

  get secondsLeft () {
    return this.printing ? this.tile.job?.secondsLeft ?? null : null
  }

  get progress () {
    return this.printing ? this.tile.job?.progress ?? null : null
  }

  /** The line under the name: the card row's own text (how Control reaches the printer, what it is doing), from the same tile fields. */
  get routeDetail () {
    if (this.busy) return 'Connecting…'
    if (this.tile.state === 'printing') return this.tile.label === 'Printing' ? 'Printing' : `Printing · ${this.tile.label}`
    return this.tile.state === 'ready' ? `Ready · ${this.tile.detail}` : this.tile.detail
  }

  get connecting () {
    return this.busy || (!this.offline && !this.noAccess && ['connecting', 'reconnecting'].includes(this.tile.state))
  }

  get stateLabel () {
    if (this.noAccess) return 'No access'
    if (this.offline) return 'Offline'
    if (this.busy) return 'Connecting'
    return LABELS[this.tile.state] ?? this.tile.label
  }

  get detail () {
    if (this.noAccess) return 'Ask the owner to share it again.'
    if (this.offline) return this.tile.detail
    if (this.tile.state === 'ready') return 'Ready'
    return this.tile.job?.file || this.tile.detail
  }

  get heaters () {
    return [
      { label: 'Nozzle', temperature: this.tile.job?.nozzle, fraction: heatFraction(this.tile.job?.nozzle, NOZZLE_HEAT_MAX) },
      { label: 'Plate', temperature: this.tile.job?.bed, fraction: heatFraction(this.tile.job?.bed, PLATE_HEAT_MAX) }
    ].filter(heater => heater.temperature != null)
  }

  open (event: MouseEvent) {
    if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    this.$emit('action', { id: 'open' })
  }

  /** A click anywhere on the row opens the printer, except on what has its own job. */
  onRowClick (event: MouseEvent) {
    const target = event.target as HTMLElement
    if (target.closest('a, button, .route-ic, [role="menu"], .v-dialog')) return
    this.$emit('action', { id: 'open' })
  }

  onLinkKey (event: KeyboardEvent) {
    if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return
    event.preventDefault()
    this.menuOpen = true
  }
}
</script>

<style lang="scss" scoped>
  .hrow {
    cursor: pointer;
    border-top: 1px solid var(--m3d-border);

    &:hover, &:focus-within, &.hrow--menu { background: var(--m3d-surface); }

    td {
      padding: 10px 12px;
      vertical-align: middle;
      white-space: nowrap;
    }
  }

  .hrow__link {
    display: flex;
    align-items: center;
    gap: 12px;
    color: inherit;
    text-decoration: none;

    b { font: 600 15px var(--m3d-font-title); }
    &:focus-visible { outline: 2px solid var(--m3d-focus-ring); outline-offset: 2px; }
    .printer-still { flex: none; width: 44px; }
  }

  .hrow__id {
    display: grid;
    min-width: 0;
  }

  .tile__detail {
    max-width: 220px;
    overflow: hidden;
    color: var(--m3d-text-muted);
    font-size: 12px;
    font-weight: 400;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hrow__job {
    max-width: 220px;
    overflow: hidden;
    color: var(--m3d-text-muted);
    text-overflow: ellipsis;
  }

  .hrow__bar {
    display: block;
    width: 120px;
    height: 4px;
    border-radius: var(--m3d-radius-pill);
    background: linear-gradient(90deg, var(--m3d-accent) calc(var(--hrow-progress) * 100%), var(--m3d-accent-soft) 0);
  }

  .hrow__heat {
    span {
      display: block;
      width: 96px;
      height: 3px;
      margin: 3px 0;
      border-radius: var(--m3d-radius-pill);
      background: linear-gradient(90deg, var(--m3d-accent) calc(var(--hrow-heat) * 100%), var(--m3d-accent-soft) 0);
    }
  }

  .hrow__bench {
    color: var(--m3d-text-muted);
    font: 500 11px var(--m3d-font-mono);
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .hrow__more button {
    width: 32px;
    height: 32px;
    border-radius: var(--m3d-radius-pill);
    color: var(--m3d-text);
    font-size: 17px;
    opacity: 0;

    &:focus-visible { opacity: 1; outline: 2px solid var(--m3d-focus-ring); }
  }

  .hrow:hover .hrow__more button, .hrow--menu .hrow__more button { opacity: 1; }

  @media (hover: none) {
    .hrow__more button { opacity: 1; }
  }

  // Phone: the job takes the width that is left and is cut with an ellipsis, so ⋯ stays on screen.
  @media (max-width: 699px) {
    .hrow__job { width: 100%; max-width: 0; }
  }
</style>
