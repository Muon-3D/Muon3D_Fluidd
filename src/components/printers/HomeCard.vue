<template>
  <article
    class="hcard"
    :class="{ 'hcard--paused': tile.state === 'paused', 'hcard--found': newlyFound || isNew, 'hcard--new': isNew, 'hcard--menu': menuOpen }"
    :data-tid="`printer-tile-${tile.key}`"
  >
    <a
      class="hcard__link"
      draggable="false"
      :href="href"
      :aria-label="`Open ${tile.name}`"
      :aria-describedby="secondsLeft === null ? undefined : descriptionId"
      :data-tid="`home-card-open-${tile.key}`"
      @click="open"
      @keydown="onLinkKey"
    />
    <div
      class="hcard__media"
      aria-hidden="true"
    >
      <printer-still
        :offline="(offline && !btReady) || noAccess || showBtDisconnected"
        :eager="eager"
      />
      <div
        v-if="progress !== null"
        class="hcard__progress"
        data-tid="hanging-progress"
        :style="{ '--hcard-progress': progress / 100 }"
      >
        <span>{{ progress }}%</span>
      </div>
      <timer-pill
        v-if="secondsLeft !== null"
        class="hcard__timer"
        :seconds-left="secondsLeft"
        :reported-at="reportedAt"
        :paused="tile.state === 'paused'"
        @description="description = $event"
      />
    </div>
    <div class="hcard__meta">
      <div class="hcard__title">
        <h3 :title="tile.name">
          {{ tile.name }}
        </h3>
        <tone-pill
          :tone="pill.tone"
          data-tid="card-state-pill"
        >
          {{ pill.label }}
        </tone-pill>
      </div>
      <div
        class="hcard__detail"
        data-tid="card-detail"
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
        <span>{{ detail }}</span>
      </div>
      <route-icons
        class="hcard__routes"
        :facts="facts"
        :printer-key="tile.key"
        :disconnected-bluetooth="showBtDisconnected"
      />
      <div
        v-if="tile.sharedBy"
        class="hcard__shared"
      >
        <span
          aria-hidden="true"
          class="hcard__sharer-avatar"
        >
          {{ tile.sharedBy.charAt(0).toUpperCase() }}
          <span
            v-if="sharerPhoto"
            class="hcard__sharer-photo"
            :style="{ backgroundImage: `url(${JSON.stringify(sharerPhoto)})` }"
          />
        </span>
        <span
          data-tid="shared-by"
          :title="`from ${tile.sharedBy}`"
        >from {{ tile.sharedBy }}</span>
      </div>
      <button
        v-if="isNew"
        type="button"
        class="hcard__setup"
        :data-tid="`home-card-setup-${tile.key}`"
        @click="$emit('action', { id: 'set-up' })"
      >
        Set up
      </button>
    </div>
    <span
      v-if="secondsLeft !== null"
      :id="descriptionId"
      class="sr-only"
    >{{ description }}</span>
    <button
      ref="more"
      type="button"
      class="hcard__more"
      aria-haspopup="menu"
      :aria-expanded="menuOpen ? 'true' : 'false'"
      :aria-label="`More actions for ${tile.name}`"
      :data-tid="`home-card-more-${tile.key}`"
    >
      ⋯
    </button>
    <home-card-menu
      :value="menuOpen"
      :opener="opener"
      :name="tile.name"
      :context="menuContext"
      @input="setMenu"
      v-on="menuListeners"
    />
    <rename-printer-dialog
      v-if="renameOpen"
      :value="true"
      :name="tile.entry.name"
      :printer-id="tile.entry.cloud?.id"
      :local-api-url="tile.entry.saved[0]?.apiUrl"
      @input="renameOpen = false"
      @saved="refreshCards"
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
  </article>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import HomeCardMenu from './HomeCardMenu.vue'
import PrinterStill from './PrinterStill.vue'
import RouteIcons from './RouteIcons.vue'
import TimerPill from './TimerPill.vue'
import TonePill from './TonePill.vue'
import { cloudControlBlocked, type HomeCardMenuAction, type HomeCardMenuActionId, type HomeCardMenuContext } from './home-card-menu'
import { buildConnectionFacts, type ConnectionFacts } from '@/services/muon-cloud/connection-facts'
import { activeSlug, printerPath, slugForInstance } from '@/services/printer-pages'
import { slugForCloudPrinter } from '@/services/printer-pages/slug'
import { instanceFor, instanceForHost, lanFetch } from '@/services/muon-cloud/discovery'
import { cloudPrinterConnection, cloudState, refreshPrinters } from '@/services/muon-cloud/state'
import { cloudApi, CloudError, type CloudAccount } from '@/services/muon-cloud/api'
import { accountApi } from '@/services/account/api'
import { publicAvatarUrl } from '@/services/account/avatar'
import { releaseBluetoothLink } from '@/services/muon-ble/link'
import type Printers from '@/views/Printers.vue'
import type { DirectoryEntry } from '@/services/muon-cloud/directory'
import { isNewCard, type PrinterTile, type TileTone } from '@/services/printers-page/model'
import { cardStatePill, unreachablePill } from '@/services/printers-page/grid'
import { routeIcons } from '@/services/printers-page/route-icons'

const ACTIONS: HomeCardMenuActionId[] = [
  'open', 'pause', 'resume', 'stop', 'start', 'share', 'rename', 'move',
  'details', 'connection', 'ble-disconnect', 'reconnect', 'remove', 'leave', 'save', 'link', 'ask',
  'connect-local', 'connect-cloud', 'connect-bluetooth', 'retry-bluetooth', 'set-up'
]
/** The printer's own actions the menu keeps (#631's link flow and the route rows), with their menu glyphs. */
const PRINTER_ACTION_ICONS = {
  link: 'link',
  ask: 'lock',
  'connect-local': 'wifi',
  'connect-cloud': 'cloud',
  'connect-bluetooth': 'bt',
  'retry-bluetooth': 'bt'
} as const

/** Where a card goes: a new printer has no page of its own yet, so it opens the start of set-up (frame 2.22f). */
export const newPrinterPath = (tile: Pick<PrinterTile, 'setupId'>) => `/printers/new/${encodeURIComponent(tile.setupId ?? '')}`

function homeCardPath (entry: DirectoryEntry) {
  const slug = entry.active ? activeSlug() : null
  if (slug) return printerPath(slug)
  const instance = entry.saved[0] ?? (entry.lan
    ? instanceFor(entry.lan)
    : entry.host ? instanceForHost(entry.host, entry.name, entry.endpointId) : null)
  if (instance) return printerPath(slugForInstance(instance))
  return entry.cloud ? printerPath(slugForCloudPrinter(entry.cloud)) : '/'
}

/**
 * Bluetooth was disconnected (frame 2.15b): this browser remembers the printer, nothing is carrying or holding a link,
 * and no other route reaches it. A printer only found nearby (not saved) is never "disconnected".
 */
export function bluetoothDisconnected (entry: DirectoryEntry, facts: ConnectionFacts): boolean {
  return entry.section !== 'found' && facts.bluetoothPaired && !facts.bluetoothLinkUp && !facts.bluetoothCarrying &&
    routeIcons(facts).icons.length === 0
}

/**
 * Frame 2.15b as the card shows it: connecting, no access and an unreachable printer all say more, so they win.
 * (The card's own `busy` override stays in the component.)
 */
export function bluetoothDisconnectedShown (tile: PrinterTile, facts: ConnectionFacts, noAccess: boolean, connecting: boolean): boolean {
  return bluetoothDisconnected(tile.entry, facts) && !connecting && !noAccess && tile.state !== 'unreachable'
}

/** Frame 2.15a: ready, and an open Bluetooth link is the only route. It beats the offline flag. */
export function bluetoothReady (tile: PrinterTile, facts: ConnectionFacts): boolean {
  const icons = routeIcons(facts).icons
  return tile.state === 'ready' && icons.length === 1 && icons[0].key === 'ble' && icons[0].state === 'in-use'
}

/** TODO(KAN-9363): flip to true once Reconnect Bluetooth is wired; until then the menu does not offer a row that does nothing. */
const RECONNECT_WIRED = false

function homeCardModel (tile: PrinterTile, signedIn: boolean, online: boolean, eager: boolean, newlyFound: boolean) {
  const entry = tile.entry
  const status = entry.cloud && cloudState.status[entry.cloud.id]
  const offline = tile.state === 'offline' || (!online && !!entry.cloud && entry.active !== 'local' && !entry.lan?.health?.status?.reachable)
  const noAccess = !!entry.cloud && entry.active !== 'local' && status?.error === 'refused'
  const facts = buildConnectionFacts(entry, { signedIn, status })
  if (offline) Object.assign(facts, { active: null, relaySessionUp: false, relayReachable: false, onThisNetwork: false })
  // Frame 2.15b: a "Not connected" card cannot start a print, so its menu reads as offline too. This ignores `busy` (Connecting is brief).
  const connecting = !offline && !noAccess && ['connecting', 'reconnecting'].includes(tile.state)
  const btShown = bluetoothDisconnectedShown(tile, facts, noAccess, connecting)
  const menuContext: HomeCardMenuContext = {
    kind: isNewCard(tile) ? 'new' : facts.shared ? 'shared' : entry.section === 'found' ? 'found' : facts.bluetoothPaired && !entry.host && !facts.linkedMine ? 'bt-only' : 'own',
    state: (offline && !bluetoothReady(tile, facts)) || noAccess || btShown
      ? 'offline'
      : tile.state === 'printing' || tile.state === 'paused' ? tile.state : tile.state === 'ready' ? 'idle' : 'offline',
    signedIn,
    ownerName: tile.sharedBy ?? undefined,
    onNetwork: facts.onThisNetwork,
    hasConnection: true,
    bleLinkOpen: facts.bluetoothLinkUp,
    bleReconnect: RECONNECT_WIRED && bluetoothDisconnected(entry, facts),
    controlBlocked: cloudControlBlocked(entry.cloud),
    canLeave: !!entry.cloud && 'share_id' in entry.cloud && !!entry.cloud.share_id,
    canSave: entry.row?.action === 'open'
  }
  return {
    tile,
    facts,
    menuContext,
    eager,
    newlyFound,
    offline,
    noAccess,
    path: isNewCard(tile) ? newPrinterPath(tile) : homeCardPath(entry),
    reportedAt: entry.active ? undefined : (status?.reachable ? status : entry.lan?.health?.status)?.updatedAt
  }
}

type CloudListView = Pick<Printers, 'account' | 'gone' | 'cloudListProblem'>

/** Apply the retry's own result because the background refresh suppresses request failures. */
async function retryCloudPrinters (view: CloudListView, account: CloudAccount) {
  const current = () => !view.gone && view.account === account
  const sentAt = Date.now()
  const previousList = cloudState.printersAsOf
  try {
    const { printers } = await cloudApi.printers()
    if (!current()) return
    if (cloudState.printersAsOf <= sentAt) {
      cloudState.printers = printers
      cloudState.printersAsOf = sentAt
    }
    view.cloudListProblem = null
  } catch (error) {
    if (current() && cloudState.printersAsOf === previousList) {
      view.cloudListProblem = { code: error instanceof CloudError ? String(error.body.code ?? '') : '' }
    }
  }
}

function cardMenuContext (
  view: Pick<Printers, 'foundActions' | 'actionsFor'>,
  card: ReturnType<typeof homeCardModel>,
  busy: boolean
): HomeCardMenuContext {
  const { tile, menuContext } = card
  const { entry } = tile
  const actions = entry.section === 'found' ? view.foundActions(entry) : view.actionsFor(entry)
  const printerActions = actions.flatMap((action): HomeCardMenuAction[] => {
    const { id, label, disabled, hint } = action
    return id in PRINTER_ACTION_ICONS
      ? [{ id: id as keyof typeof PRINTER_ACTION_ICONS, label, disabled, hint, icon: PRINTER_ACTION_ICONS[id as keyof typeof PRINTER_ACTION_ICONS] }]
      : []
  })
  return { ...menuContext, printerActions, state: busy ? 'offline' : menuContext.state }
}

async function homePrint (tile: PrinterTile, action: 'pause' | 'resume' | 'cancel') {
  const { lan, cloud } = tile.entry
  const path = `/printer/print/${action}`
  const options = { method: 'POST' }
  try {
    const response = lan && !tile.remote
      ? await lanFetch(`${lan.apiUrl}${path}`, options)
      : cloud ? await (await cloudPrinterConnection(cloud.id)).fetch(path, options) : null
    if (response?.ok) return null
  } catch { /* report the same message when the route is unavailable */ }
  return `Could not ${action === 'cancel' ? 'stop' : action} ${tile.name}.`
}

function confirmHomeRemoval (tile: PrinterTile, confirm: Vue['$confirm']) {
  return confirm(`Control forgets ${tile.name} in this browser.`, {
    title: `Remove ${tile.name}?`, buttonTrueText: 'Remove', danger: true
  })
}

async function leaveHomePrinter (tile: PrinterTile, confirm: Vue['$confirm']) {
  const printer = tile.entry.cloud
  const shareId = printer && 'share_id' in printer ? printer.share_id : null
  if (!printer || typeof shareId !== 'string') return null
  const owner = tile.sharedBy || 'the owner'
  const confirmed = await confirm(`You won't see it or be able to print on it until ${owner} shares it again.`, {
    title: `Leave ${tile.name}?`, buttonTrueText: 'Leave', danger: true
  })
  if (!confirmed) return null
  try {
    await accountApi.removeShare(printer.id, shareId)
    await refreshPrinters()
    return `You left ${tile.name}`
  } catch (error) {
    return error instanceof Error ? error.message : 'Could not leave this printer.'
  }
}

export interface HomeCardAction {
  id: HomeCardMenuActionId
  group?: string
}

type CardActionHandlers = Pick<Printers,
  '$confirm' | '$router' | 'account' | 'accountDialog' | 'notice' | 'openCardEntry' | 'openFoundEntry' | 'onFoundAction' |
  'openAccess' | 'control' | 'pausePrint' | 'resumePrint' | 'cancelPrint' | 'moveToGroup' | 'remove'>

/** The printer's access panel. An unopened printer is opened like a card click first; `openAccess` would hold the LAN route. */
async function openAccessPanel (view: CardActionHandlers, entry: DirectoryEntry) {
  if (entry.active) return view.openAccess(entry)
  // The page shows the panel once the open succeeds, and only if no newer card open has overtaken it.
  return view.openCardEntry(entry, 'access')
}

async function activate (view: CardActionHandlers, tile: PrinterTile, action: HomeCardAction): Promise<unknown> {
  const entry = tile.entry
  switch (action.id) {
    case 'open': return isNewCard(tile) ? view.$router.push(newPrinterPath(tile)).catch(() => {}) : view.openCardEntry(entry)
    case 'set-up': return view.$router.push(newPrinterPath(tile)).catch(() => {})
    case 'start': return view.openCardEntry(entry, 'jobs')
    case 'link':
    case 'ask':
    case 'connect-local':
    case 'connect-cloud':
    case 'connect-bluetooth':
    case 'retry-bluetooth': return view.onFoundAction(entry, action.id)
    case 'pause':
    case 'resume': {
      const command = action.id
      return view.control(async () => {
        if (entry.active) return command === 'pause' ? view.pausePrint() : view.resumePrint()
        view.notice = await homePrint(tile, command)
      })
    }
    case 'stop':
      // The printer Control is on asks "Cancel this print?" itself; another one asks the same here, then
      // stops over the route the Pause and Resume above use.
      return view.control(async () => {
        if (entry.active) return view.cancelPrint()
        const confirmed = await view.$confirm(
          "The print stops and can't be picked up again. What has printed stays on the plate: take it off before the next print.",
          { title: 'Cancel this print?', buttonTrueText: 'Cancel the print', buttonFalseText: 'Keep printing', danger: true }
        )
        if (confirmed) view.notice = await homePrint(tile, 'cancel')
      })
    case 'move':
      if (entry.cloud && action.group) view.moveToGroup(entry.cloud.id, action.group)
      else if (!view.account) view.accountDialog = true
      return
    case 'share':
      if (!view.account) { view.accountDialog = true; return }
      return openAccessPanel(view, entry)
    // Neither Connection nor Details connects on its own terms: an unopened printer opens the way a click on
    // the card does (Auto), and only then is its access panel shown. Connect locally is its own row.
    case 'connection':
    case 'details':
      // A new printer has no access panel yet: both rows go to the start of set-up (frame 2.22a).
      return isNewCard(tile) ? view.$router.push(newPrinterPath(tile)).catch(() => {}) : openAccessPanel(view, entry)
    case 'remove':
      if (await confirmHomeRemoval(tile, view.$confirm.bind(view))) view.remove(entry)
      return
    case 'leave':
      view.notice = await leaveHomePrinter(tile, view.$confirm.bind(view))
      return
    case 'save': return view.openFoundEntry(entry)
    case 'ble-disconnect':
      return entry.endpointId ? releaseBluetoothLink(entry.endpointId) : undefined
    // TODO(KAN-9363): reopen the link without a new search or chooser. The card emits `reconnect`; nothing acts on it yet.
    case 'reconnect':
      break
  }
}

export const homeCardActions = {
  homeCardModel,
  cardMenuContext,
  retryCloudPrinters,
  activate
}

let nextDescriptionId = 0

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
export default class HomeCard extends Vue {
  @Prop({ type: Object, required: true }) readonly tile!: PrinterTile
  @Prop({ type: Object, required: true }) readonly facts!: ConnectionFacts
  @Prop({ type: Object, required: true }) readonly menuContext!: HomeCardMenuContext
  @Prop({ type: String, required: true }) readonly href!: string
  @Prop({ type: Boolean }) readonly busy!: boolean
  @Prop({ type: Boolean }) readonly eager!: boolean
  @Prop({ type: Boolean }) readonly canGroup!: boolean
  @Prop({ type: Boolean }) readonly newlyFound!: boolean
  /** Frame 2.14: when a found printer answered, such as 'answered in 0.4 s'. */
  @Prop({ type: String, default: '' }) readonly answered!: string
  @Prop({ type: Boolean }) readonly offline!: boolean
  @Prop({ type: Boolean }) readonly noAccess!: boolean
  @Prop({ type: Number }) readonly reportedAt?: number

  readonly descriptionId = `home-card-time-${++nextDescriptionId}`
  description = ''
  opener: HTMLButtonElement | null = null
  menuOpen = false
  moveOpen = false
  renameOpen = false

  mounted () {
    this.opener = this.$refs.more as HTMLButtonElement
  }

  get menuListeners () {
    return Object.fromEntries(ACTIONS.map(action => [action, () => {
      if (action === 'connection') this.setMenu(false)
      if (action === 'rename') this.renameOpen = true
      else if (action === 'move' && this.canGroup && this.tile.entry.cloud) this.moveOpen = true
      else this.$emit('action', { id: action } satisfies HomeCardAction)
    }]))
  }

  get moveGroups () {
    return [{ id: 'ungrouped', name: 'Not in a group' }, ...cloudState.layout.groups]
  }

  moveTo (group: string) {
    this.$emit('action', { id: 'move', group } satisfies HomeCardAction)
    this.moveOpen = false
  }

  refreshCards () {
    refreshPrinters().catch(() => {})
  }

  /** A printer nobody has set up (frame 2.22): one Set up button instead of the heat bars. */
  get isNew () {
    return isNewCard(this.tile)
  }

  get printing () {
    return !this.offline && !this.noAccess && !this.showBtDisconnected && (this.tile.state === 'printing' || this.tile.state === 'paused')
  }

  get secondsLeft () {
    return this.printing ? this.tile.job?.secondsLeft ?? null : null
  }

  get progress () {
    return this.printing ? this.tile.job?.progress ?? null : null
  }

  get connecting () {
    return this.busy || (!this.offline && !this.noAccess && ['connecting', 'reconnecting'].includes(this.tile.state))
  }

  get showBtDisconnected (): boolean {
    return bluetoothDisconnectedShown(this.tile, this.facts, this.noAccess, this.connecting)
  }

  /** Frame 2.15a: ready, and Bluetooth is the only route (an open link beats the offline flag). */
  get btReady (): boolean {
    return bluetoothReady(this.tile, this.facts)
  }

  get pill (): { label: string, tone: TileTone } {
    if (this.noAccess) return { label: 'No access', tone: 'warn' }
    if (this.busy) return { label: 'Connecting', tone: 'run' }
    if (this.isNew) return { label: 'New', tone: 'info' }
    if (this.tile.state === 'unreachable') return unreachablePill(this.tile, this.reportedAt)
    if (this.showBtDisconnected) return { label: 'Not connected', tone: 'off' }
    if (this.btReady) return { label: 'Ready', tone: 'ok' }
    if (this.offline && this.tile.state !== 'offline') return cardStatePill({ ...this.tile, state: 'offline' })
    return cardStatePill(this.tile)
  }

  get detail () {
    const base = this.baseDetail
    return this.answered && !this.offline && !this.noAccess ? `${base} · ${this.answered}` : base
  }

  get baseDetail () {
    if (this.noAccess) return 'Ask the owner to share it again.'
    if (!this.busy && this.btReady) return 'Ready'
    if (this.showBtDisconnected) return 'Disconnected'
    if (this.offline) return this.tile.detail
    // The route is the route icons' to say; only the hotspot is told here, as it is not one of the icons.
    if (this.tile.state === 'ready') return /hotspot/i.test(this.tile.detail) ? `Ready · ${this.tile.detail}` : 'Ready'
    return this.tile.job?.file || this.tile.detail
  }

  get sharerPhoto () {
    const sharer = this.tile.entry.cloud?.sharer
    return sharer && 'avatar_url' in sharer && typeof sharer.avatar_url === 'string'
      ? publicAvatarUrl(sharer.avatar_url)
      : null
  }

  open (event: MouseEvent) {
    if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    this.$emit('action', { id: 'open' } satisfies HomeCardAction)
  }

  onLinkKey (event: KeyboardEvent) {
    if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return
    event.preventDefault()
    this.setMenu(true)
  }

  setMenu (open: boolean) {
    if (open) performance.mark('e05:card-menu-open')
    this.menuOpen = open
    if (open) this.$nextTick(() => performance.mark('e05:card-menu-visible'))
  }
}
</script>

<style lang="scss" scoped>
  .hcard {
    position: relative;
    min-width: 0;
    padding: 8px 8px 16px;
    border-radius: var(--m3d-radius-md);
    background: var(--m3d-surface);
    transition: box-shadow var(--m3d-motion-slower) var(--m3d-ease-standard);
  }

  .hcard:hover, .hcard:focus-within, .hcard--menu { z-index: 3; }
  .hcard--found { box-shadow: 0 0 0 1.5px var(--m3d-accent); transition: none; }

  .hcard__link {
    position: absolute;
    z-index: 1;
    inset: 0;
    border-radius: inherit;
  }

  .hcard__link:focus-visible, .hcard__more:focus-visible {
    outline: 3px solid var(--m3d-focus-ring);
    outline-offset: 2px;
  }

  .hcard__media {
    position: relative;
    aspect-ratio: 5 / 4;
    overflow: hidden;
    border-radius: var(--m3d-radius-float);
    background: var(--m3d-surface-2);
  }

  .hcard__progress {
    position: absolute;
    inset: 0 auto auto 22px;
    width: 2px;
    height: calc((100% - 34px) * var(--hcard-progress));
    background: currentColor;
    color: var(--m3d-accent);

    span {
      position: absolute;
      top: 100%;
      font: 600 12px var(--m3d-font-mono);
      font-variant-numeric: tabular-nums;
    }
  }

  .hcard--paused .hcard__progress { color: var(--m3d-warning); }

  .hcard__timer {
    position: absolute;
    top: 12px;
    right: 12px;
    transition: right var(--m3d-motion-fast) var(--m3d-ease-standard);
  }

  /* Frame 2.18: the route icons sit under the status line, not on the picture. */
  .hcard__routes { position: relative; margin-top: 4px; }

  .hcard__routes :deep(.route-ic) {
    min-width: 24px;
    min-height: 24px;
  }

  .hcard__meta { padding: 0 8px; }

  .hcard__title {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    min-width: 0;

    h3 {
      overflow: hidden;
      margin: 0;
      font: 600 17px var(--m3d-font-title);
      letter-spacing: -0.01em;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  }

  .hcard__detail {
    display: flex;
    align-items: center;
    gap: 6px;
    color: var(--m3d-text-muted);
    font-size: 13px;

    span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  }

  .hcard__shared {
    display: flex;
    align-items: center;
    gap: 6px;
    color: var(--m3d-text-muted);
    font-size: 12.5px;

    [data-tid='shared-by'] { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    strong { color: var(--m3d-text); font-weight: 600; }
  }

  .hcard__sharer-avatar {
    position: relative;
    display: grid;
    flex: none;
    width: 20px;
    height: 20px;
    place-items: center;
    overflow: hidden;
    border-radius: var(--m3d-radius-pill);
    background: var(--m3d-accent-soft);
    color: var(--m3d-text);
  }

  .hcard__sharer-photo {
    position: absolute;
    inset: 0;
    background-position: center;
    background-size: cover;
  }

  .hcard__setup {
    position: relative;
    z-index: 2;
    width: 100%;
    height: 36px;
    margin-top: 10px;
    border-radius: var(--m3d-radius-pill);
    background: var(--m3d-accent);
    color: var(--m3d-on-accent, #fff);
    font: 600 14px var(--m3d-font-title);
  }

  .hcard__setup:focus-visible {
    outline: 3px solid var(--m3d-focus-ring);
    outline-offset: 2px;
  }

  // The teal New pill (the shared "info" tone is blue).
  .hcard--new :deep(.tone-pill--info) {
    background: color-mix(in srgb, var(--m3d-accent) 16%, transparent);
    color: var(--m3d-accent);
  }

  .hcard__more {
    position: absolute;
    z-index: 3;
    top: 20px;
    right: 20px;
    display: grid;
    place-items: center;
    width: 34px;
    height: 34px;
    border-radius: var(--m3d-radius-pill);
    background: var(--m3d-surface);
    color: var(--m3d-text);
    font-size: 17px;
    opacity: 0;
    transition: opacity var(--m3d-motion-fast) var(--m3d-ease-standard);
  }

  .hcard:hover .hcard__more, .hcard:focus-within .hcard__more, .hcard--menu .hcard__more { opacity: 1; }
  .hcard:hover .hcard__timer, .hcard:focus-within .hcard__timer, .hcard--menu .hcard__timer { right: 56px; }
  .hcard--menu .hcard__more { box-shadow: 0 0 0 1.5px var(--m3d-accent); }

  @media (hover: none) {
    .hcard__more { opacity: 1; }
    .hcard__timer { right: 56px; }
  }

  @media (prefers-reduced-motion: reduce) {
    .hcard, .hcard__timer { transition: none; }
  }

  html.m3d-reduced-motion .hcard,
  html.m3d-reduced-motion .hcard__timer { transition: none; }
</style>
