<template>
  <article
    class="hcard"
    :class="{ 'hcard--paused': tile.state === 'paused', 'hcard--found': newlyFound, 'hcard--menu': menuOpen }"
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
        :offline="offline || noAccess"
        :eager="eager"
      />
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
      <div
        v-if="tile.stale && !noAccess"
        class="hcard__reading"
      >
        <tone-pill
          :tone="pill.tone"
          data-tid="card-state-pill"
        >
          {{ pill.label }}
        </tone-pill>
        <span
          v-for="line in tile.heaterLines"
          :key="line"
        >{{ line }}</span>
      </div>
      <div class="hcard__title">
        <h3 :title="tile.name">
          {{ tile.name }}
        </h3>
        <tone-pill
          v-if="!tile.stale || noAccess"
          :tone="pill.tone"
          data-tid="card-state-pill"
        >
          {{ pill.label }}
        </tone-pill>
      </div>
      <div class="hcard__line">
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
          :hotspot-route="hotspotRoute"
          :hide-offline-label="offline || tile.state === 'here' || tile.state === 'unconfirmed'"
          @connect="connectIcon"
        />
      </div>
      <!-- These three set the card's height: they wait with its place (places.ts). -->
      <div
        v-if="place.sharedBy"
        class="hcard__shared"
      >
        <span
          aria-hidden="true"
          class="hcard__sharer-avatar"
        >
          {{ place.sharedBy.charAt(0).toUpperCase() }}
          <span
            v-if="sharerPhoto"
            class="hcard__sharer-photo"
            :style="{ backgroundImage: `url(${JSON.stringify(sharerPhoto)})` }"
          />
        </span>
        <span
          data-tid="shared-by"
          :title="`from ${place.sharedBy}`"
        >from {{ place.sharedBy }}</span>
      </div>
      <button
        v-if="tile.state === 'new'"
        type="button"
        class="btn btn--sm btn--primary hcard__save"
        data-tid="card-set-up"
        @click="open"
      >
        {{ $t('app.muon.setup.not_set_up.go') }}
      </button>
      <button
        v-else-if="place === tile ? menuContext.canSave : place.entry.row?.action === 'open' && !!place.entry.host"
        type="button"
        class="btn btn--sm hcard__save"
        data-tid="found-save"
        @click="menuListeners.save()"
      >
        Save
      </button>
      <shared-with-row
        :printer-id="place.entry.cloud?.id"
        :owner="ownsCloudPrinter"
      />
      <new-key-note
        v-if="tile.entry.older"
        :entry="tile.entry"
      />
    </div>
    <span
      v-if="secondsLeft !== null"
      :id="descriptionId"
      class="d-sr-only"
    >{{ description }}</span>
    <button
      ref="more"
      v-stop-on-landing.opener
      type="button"
      class="hcard__more printer-more"
      aria-haspopup="menu"
      :aria-expanded="menuOpen ? 'true' : 'false'"
      :aria-label="$t('app.home_card_menu.more_actions', { name: tile.name }).toString()"
      :data-tid="`home-card-more-${tile.key}`"
    >
      ⋯
    </button>
    <stop-mark
      class="hcard__mark"
      :entry="tile.entry"
      :printer-key="tile.key"
    />
    <home-card-menu
      :value="menuOpen"
      :opener="opener"
      :name="tile.name"
      :context="menuContext"
      :aim-stop="aimStop"
      :stop-target="stopTarget"
      :facts="menuFacts"
      @connection-action="onConnectionAction"
      @prefer="onPreferRoute"
      @input="setMenu"
      v-on="menuListeners"
    />
    <rename-printer-dialog
      v-if="renameOpen"
      :value="true"
      :name="tile.entry.name"
      :printer-id="tile.entry.cloud?.id"
      :local-api-url="tile.entry.saved[0]?.apiUrl"
      :local-endpoint-id="tile.entry.saved[0] ? (tile.entry.saved[0].endpointId ?? '') : undefined"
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
import { stopOnLanding } from '@/directives/stop-on-landing'
import { Component, Prop, Vue } from 'vue-property-decorator'
import HomeCardMenu from './HomeCardMenu.vue'
import PrinterStill from './PrinterStill.vue'
import NewKeyNote from './NewKeyNote.vue'
import StopMark from './StopMark.vue'
import RouteIcons from './RouteIcons.vue'
import SharedWithRow from './SharedWithRow.vue'
import TimerPill from './TimerPill.vue'
import TonePill from './TonePill.vue'
import { cardStopTarget, forgetCardStop, pressCardStop } from '@/services/control/card-stop'
import { placed } from '@/services/printers-page/places'
import { cloudControlBlocked, type HomeCardMenuActionId, type HomeCardMenuContext } from './home-card-menu'
import { hasLiveLocalEvidence } from '@/services/muon-cloud/local-presence'
import { buildConnectionFacts, type ConnectionFacts } from '@/services/muon-cloud/connection-facts'
import { activeSlug, printerPath, slugForInstance } from '@/services/printer-pages'
import { slugForCloudPrinter } from '@/services/printer-pages/slug'
import { instanceFor, instanceForHost, lanFetch } from '@/services/muon-cloud/discovery'
import { cloudPrinterConnection, cloudState, loadPrinterList, refreshPrinters, unlinkOwnedPrinter } from '@/services/muon-cloud/state'
import { CloudError, type CloudAccount } from '@/services/muon-cloud/api'
import { openShare } from '@/services/share/share-intent'
import { accountApi } from '@/services/account/api'
import { publicAvatarUrl } from '@/services/account/avatar'
import { rememberedName } from '@/services/muon-ble/nearby'
import { releaseBluetoothLink } from '@/services/muon-ble/link'
import { stopRunning } from '@/services/control/stop-running'
import { STOP_STILL_SENT, letGoAfterStops, stopsOver } from '@/services/control/after-stops'
import { liveRouteOf, localRouteOf, printerLinkState } from '@/mixins/printer-entries'
import { activationState } from '@/services/muon-cloud/activate'
import { chooseRouteMode, openUnderWay } from '@/services/muon-cloud/route-choice'
import { chooseRelay } from '@/services/secure-origin/hosted'
import { connectionModel, routeInUse, type ConnMode, type ConnRoute, type RowActionKind } from '@/components/connection/connection-rows'
import type Printers from '@/views/Printers.vue'
import { sessionGone } from '@/services/connection/view'
import { canSharePrinter, type DirectoryEntry } from '@/services/muon-cloud/directory'
import { currentReading } from '@/util/last-reading'
import { canResume, canStart, jobName, type PrinterTile, type TileTone } from '@/services/printers-page/model'
import { cardStatePill, formatLastSeenAge, isCardOffline, lastSeenSeconds, unreachablePill } from '@/services/printers-page/grid'
import { placeLine } from './card-place-line'
import { PRODUCT_FULL } from '@/services/suite/product-name'

const ACTIONS: HomeCardMenuActionId[] = [
  'open', 'pause', 'resume', 'stop', 'start', 'share', 'rename', 'move',
  'details', 'ble-disconnect', 'remove', 'unlink', 'leave', 'save', 'link', 'ask',
  'retry-bluetooth'
]
function homeCardPath (entry: DirectoryEntry) {
  const slug = entry.active ? activeSlug() : null
  if (slug) return printerPath(slug)
  const instance = entry.saved[0] ?? (entry.lan
    ? instanceFor(entry.lan)
    : entry.host ? instanceForHost(entry.host, entry.name, entry.endpointId) : null)
  if (instance) return printerPath(slugForInstance(instance))
  return entry.cloud ? printerPath(slugForCloudPrinter(entry.cloud)) : '/'
}

// Older firmware can answer without print stats. Start only opens the file list.
function canOpenJobs (tile: PrinterTile) {
  if (canStart(tile)) return true
  if (tile.state !== 'ready' || tile.stale || tile.lastPrint || tile.job) return false
  const { lan, cloud } = tile.entry
  const status = lan?.health?.status ?? (cloud && cloudState.status[cloud.id])
  return !!status?.reachable && !status.state
}

function homeCardModel (tile: PrinterTile, signedIn: boolean, online: boolean, eager: boolean, newlyFound: boolean) {
  const entry = tile.entry
  const status = entry.cloud && cloudState.status[entry.cloud.id]
  // Offline wins over "On this network" only when nothing local answers (local-presence.ts); the same rule the page counts by.
  const offline = isCardOffline(tile, online)
  const noAccess = !!entry.cloud && entry.active !== 'local' && status?.error === 'refused'
  const connectionFacts = buildConnectionFacts(entry, { signedIn, status })
  const facts = { ...connectionFacts }
  // Hosted Control can offer a secure LAN name even without a discovered host.
  // A listing supplies a route to try, not a local answer.
  if (!connectionFacts.onThisNetwork && localRouteOf(entry).kind === 'secure' && hasLiveLocalEvidence(entry)) connectionFacts.onThisNetwork = true
  const live = liveRouteOf(entry)
  if (offline) {
    // The Connection menu reads connectionFacts: an Offline card offers no live relay or network route there either.
    const none = { active: null, relaySessionUp: false, relayReachable: false, onThisNetwork: false }
    Object.assign(facts, none)
    Object.assign(connectionFacts, none)
  }
  const print = tile.state === 'printing' || tile.state === 'paused' ? tile.state : undefined
  const current = offline ? 'offline' : print ?? (canOpenJobs(tile) ? 'idle' : 'offline')
  const menuContext: HomeCardMenuContext = {
    kind: facts.shared ? 'shared' : entry.section === 'found' ? 'found' : facts.bluetoothPaired && !entry.host && !facts.linkedMine ? 'bt-only' : 'own',
    state: noAccess ? 'offline' : tile.lastPrint ?? current,
    resumeBlocked: offline || !canResume(tile),
    signedIn,
    ownerName: tile.sharedBy ?? undefined,
    hasConnection: true,
    connectionIcon: live === 'ble' ? 'bt' : live === 'cloud' || facts.shared ? 'cloud' : 'wifi',
    bleLinkOpen: facts.bluetoothLinkUp,
    controlBlocked: cloudControlBlocked(entry.cloud),
    // Operator is also the role of an operating share. Only an explicit linked row proves ownership.
    linkState: tile.sharedBy ? 'linked_elsewhere' : printerLinkState(entry),
    canUnlink: signedIn && entry.cloud?.shared === false && !tile.sharedBy,
    canLeave: !!entry.cloud && 'share_id' in entry.cloud && !!entry.cloud.share_id,
    canSave: entry.row?.action === 'open' && !!entry.host,
    canShare: canSharePrinter(entry)
  }
  return {
    tile,
    facts,
    connectionFacts,
    menuContext,
    eager,
    newlyFound,
    offline,
    noAccess,
    lastFile: jobName(tile.job?.file || status?.filename || entry.lan?.health?.status?.filename || null),
    path: homeCardPath(entry),
    reportedAt: entry.active ? undefined : (status?.reachable ? status : entry.lan?.health?.status)?.updatedAt
  }
}

type CloudListView = Pick<Printers, 'account' | 'gone' | 'cloudListProblem'>

/** Apply the retry's own result because the background refresh suppresses request failures. */
async function retryCloudPrinters (view: CloudListView, account: CloudAccount) {
  const current = () => !view.gone && view.account === account
  const previousList = cloudState.printersAsOf
  try {
    await loadPrinterList(current)
    if (!current()) return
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
  const id = entry.endpointId ?? entry.cloud?.id
  const actions = entry.section === 'found' ? view.foundActions(entry) : view.actionsFor(entry)
  return {
    ...menuContext,
    resumeBlocked: busy || menuContext.resumeBlocked,
    canAsk: actions.some(action => action.id === 'ask'),
    canReconnectBluetooth: !busy && !!id && card.facts.bluetoothSupported && !menuContext.bleLinkOpen && (
      card.facts.bluetoothPaired || !!rememberedName(id) ||
      actions.some(action => action.id === 'retry-bluetooth' && !action.disabled)
    ),
    state: busy && menuContext.state === 'idle' ? 'offline' : menuContext.state
  }
}

// Only this request expires. The connection may be shared with other commands.
async function homePrint (view: CardActionHandlers, tile: PrinterTile, action: 'pause' | 'resume' | 'cancel') {
  const { lan, cloud } = tile.entry
  const path = `/printer/print/${action}`
  const local = lan && !tile.remote
  const resume = action === 'resume'
  const account = cloudState.account?.id
  const started = Date.now()
  const steady = performance.now()
  const controller = new AbortController()
  const { signal } = controller
  let sent = false
  let warned = false
  let givenUp = false
  const unconfirmed = `Resume for ${tile.name} is not confirmed. Check the printer.`
  const sentLine = `${action === 'pause' ? 'Pause' : 'Cancel'} sent to ${tile.name}.`
  const dropped = `Resume was not sent to ${tile.name}. Check the printer and try again.`
  const tooLate = () => Date.now() - started >= 3000 || performance.now() - steady >= 3000
  const valid = () => {
    if (!resume) return true
    if (signal.aborted || Date.now() < started || tooLate() ||
        view.openingKey === tile.key || cloudState.account?.id !== account) return false
    const status = local ? lan.health?.status : cloud && cloudState.status[cloud.id]
    if (cloud) {
      const current = cloudState.printers.find(p => p.id === cloud.id)
      if (!current || cloudControlBlocked(current) || (status?.via === 'relay' && !current.online)) return false
    }
    return status?.state === 'paused' && status.reachable && currentReading(status.updatedAt)
  }
  const check = () => {
    if (!valid()) {
      controller.abort()
      signal.throwIfAborted()
    }
  }
  const sending = () => {
    // The relay itself can still be dialling after cloudPrinterConnection resolves.
    // Recheck here even if a suspended tab has not run its timer yet.
    check()
    sent = true
    // On this network the browser may still be holding the request, so its deadline stays.
    if (local) return
    clearTimeout(timer)
    if (!resume && tooLate()) warned = true
    if (warned) view.notice = sentLine
  }
  let timer: ReturnType<typeof setTimeout>
  const expired = new Promise<null>(resolve => {
    timer = setTimeout(() => {
      if (sent && !local) return
      if (resume) {
        givenUp = true
        controller.abort()
        resolve(null)
      } else {
        warned = true
        view.notice = `Not sent yet, ${tile.name} isn't answering. Look at the printer.`
      }
    }, 3000)
  })
  const send = async () => {
    check()
    const options = { method: 'POST', signal }
    if (local) {
      sending()
      return lanFetch(`${lan.apiUrl}${path}`, options)
    }
    if (!cloud) return null
    const connection = await cloudPrinterConnection(cloud.id)
    check()
    return connection.fetch(path, options, undefined, sending)
  }
  try {
    const response = await Promise.race([send(), expired])
    if (response?.ok) {
      if (!warned) view.notice = null
      else if (local) view.notice = sentLine
      return
    }
    // The printer answered and refused: that much is known.
    if (response) givenUp = false
    else if (local && sent) givenUp = true
  } catch {
    // Report below. Without an answer, a request on this network may or may not have arrived.
    if (local && sent) givenUp = true
  } finally {
    clearTimeout(timer!)
  }
  view.notice = resume && !sent
    ? dropped
    : resume && givenUp ? unconfirmed : `Could not ${action === 'cancel' ? 'stop' : action} ${tile.name}.`
}

function confirmHomeRemoval (tile: PrinterTile, confirm: Vue['$confirm']) {
  return confirm(`${PRODUCT_FULL} forgets ${tile.name} in this browser.`, {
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
  // Leaving ends this account's way to the printer: not while a stop may be using it.
  if (stopRunning() && !await stopsOver()) return STOP_STILL_SENT
  try {
    await accountApi.removeShare(printer.id, shareId)
    forgetCardStop(tile.entry)
    await refreshPrinters()
    return `You left ${tile.name}`
  } catch (error) {
    return error instanceof Error ? error.message : 'Could not leave this printer.'
  }
}

export interface HomeCardAction {
  id: HomeCardMenuActionId
  group?: string
  routeMode?: ConnMode
  connection?: { route: ConnRoute, kind: RowActionKind }
}

type CardActionHandlers = Pick<Printers,
  '$confirm' | 'unlinking' | 'noticeLink' | 'account' | 'accountDialog' | 'notice' | 'detailsTile' | 'openCardEntry' | 'openFoundEntry' | 'onFoundAction' |
  'socketConnected' | 'printerPaused' | 'preferCardRoute' | 'openingKey' | 'control' | 'pausePrint' | 'resumePrint' | 'cancelPrint' | 'moveToGroup' | 'remove'>

async function unlinkHomePrinter (view: CardActionHandlers, entry: DirectoryEntry, name = entry.name, printing = false) {
  const account = view.account
  const printer = entry.cloud
  if (view.unlinking || !account || printer?.shared !== false) return
  view.unlinking = true
  const progress = `Unlinking ${name}…`
  try {
    const confirmed = await view.$confirm(
      `This removes ${name} from your account and saved printers in ${PRODUCT_FULL}. Everyone you shared it with loses access. Files and settings on the printer stay intact. You can link it again.` + (printing ? ` ${name} is printing: unlinking closes ${PRODUCT_FULL}'s connection to it, so you can't stop this print from here. Use the printer's own screen.` : ''),
      { title: `Unlink ${name} from your account?`, buttonTrueText: 'Unlink printer', danger: true }
    )
    if (!confirmed || view.account !== account) return
    view.noticeLink = null
    view.notice = progress
    const result = await unlinkOwnedPrinter(account, printer)
    if (result === 'unlinked') forgetCardStop(entry)
    if (view.account !== account) return
    switch (result) {
      case 'unlinked': view.notice = `${name} was unlinked from your account. You can link it again.`; break
      case 'storage': view.notice = `${name} was unlinked, but ${PRODUCT_FULL} couldn't clear this browser's saved entry.`; break
      case 'stopping': view.notice = STOP_STILL_SENT; break
      case 'refused': view.notice = `Could not unlink ${name}. Check that you still own it and try again.`; break
      case 'changed': view.notice = `The link for ${name} changed. Check your printer list.`
    }
  } catch (error) {
    if (view.account === account) {
      view.notice = error instanceof CloudError && [403, 404].includes(error.status)
        ? `Could not unlink ${name}. Check that you still own it and try again.`
        : `Could not unlink ${name}. Check your connection and try again.`
    }
  } finally {
    // The account changed mid-request: nothing else will replace the progress line, so drop it.
    if (view.notice === progress) view.notice = ''
    view.unlinking = false
  }
}

async function activate (view: CardActionHandlers, tile: PrinterTile, action: HomeCardAction): Promise<unknown> {
  const entry = tile.entry
  if (action.routeMode === 'auto') return view.onFoundAction(entry, 'connect-auto')
  if (action.routeMode) return view.preferCardRoute(entry, action.routeMode)
  if (action.connection) {
    const { route, kind } = action.connection
    if (kind === 'sign-in') { view.accountDialog = true; return }
    if (kind === 'link') return view.onFoundAction(entry, 'link')
    return view.onFoundAction(entry, kind === 'pair' ? 'pair-ble-once' : `connect-${route}-once`)
  }
  switch (action.id) {
    case 'open': return view.openCardEntry(entry)
    case 'start': return canOpenJobs(tile) && view.openCardEntry(entry, 'jobs')
    case 'link':
      if (!tile.sharedBy && printerLinkState(entry) === 'link') return view.onFoundAction(entry, 'link')
      return
    case 'ask':
    case 'retry-bluetooth': return view.onFoundAction(entry, action.id)
    case 'pause':
    case 'resume': {
      if (cloudControlBlocked(entry.cloud)) return
      const command = action.id
      if (command === 'resume' && !canResume(tile, view.openingKey === tile.key, view)) {
        view.notice = `Resume was not sent to ${tile.name}. Try again once the printer answers.`
        return
      }
      return view.control(async () => {
        if (entry.active) return command === 'pause' ? view.pausePrint() : view.resumePrint()
        await homePrint(view, tile, command)
      })
    }
    case 'stop':
      if (cloudControlBlocked(entry.cloud)) return
      return view.control(async () => {
        if (entry.active) return view.cancelPrint()
        const confirmed = await view.$confirm(`Stop the print on ${tile.name}? This cannot be undone.`, {
          title: 'Cancel this print?', buttonTrueText: 'Cancel the print', stopOrCool: true, buttonFalseText: 'Keep printing', danger: true
        })
        if (!confirmed) return
        // A role may change while the confirmation is open.
        if (entry.cloud) {
          const current = cloudState.printers.find(p => p.id === entry.cloud?.id)
          if (!current || cloudControlBlocked(current)) return
        }
        await homePrint(view, tile, 'cancel')
      })
    case 'move':
      if (entry.cloud && action.group) view.moveToGroup(entry.cloud.id, action.group)
      else if (!view.account) view.accountDialog = true
      return
    case 'share':
      if (canSharePrinter(entry)) openShare(entry.cloud?.id ?? entry.endpointId, tile.name)
      return
    case 'details':
      view.detailsTile = tile
      return
    case 'unlink': return !tile.sharedBy && unlinkHomePrinter(view, entry, tile.name, tile.state === 'printing' || tile.state === 'paused')
    case 'remove':
      if (await confirmHomeRemoval(tile, view.$confirm.bind(view))) view.remove(entry)
      return
    case 'leave':
      view.notice = await leaveHomePrinter(tile, view.$confirm.bind(view))
      return
    case 'save': return view.onFoundAction(entry, 'save')
    case 'ble-disconnect': {
      const id = entry.endpointId
      if (!id) return
      if (!stopRunning()) return releaseBluetoothLink(id)
      // Not awaited: the menu is done, and the link closes once no stop runs.
      letGoAfterStops(() => releaseBluetoothLink(id)).catch(() => {})
    }
  }
}

export const homeCardActions = {
  homeCardModel,
  cardMenuContext,
  retryCloudPrinters,
  unlinkHomePrinter,
  activate
}

let nextDescriptionId = 0

@Component({
  directives: { stopOnLanding },
  components: {
    NewKeyNote,
    StopMark,
    HomeCardMenu,
    PrinterStill,
    RouteIcons,
    SharedWithRow,
    TimerPill,
    TonePill,
    RenamePrinterDialog: () => import('./RenamePrinterDialog.vue'),
    M3Dialog: () => import('@/components/ui/M3Dialog.vue')
  }
})
export default class HomeCard extends Vue {
  @Prop({ type: Object, required: true }) readonly tile!: PrinterTile
  @Prop({ type: Object, required: true }) readonly facts!: ConnectionFacts
  @Prop({ type: Object }) readonly connectionFacts?: ConnectionFacts
  @Prop({ type: Object, required: true }) readonly menuContext!: HomeCardMenuContext
  @Prop({ type: String, required: true }) readonly href!: string
  @Prop({ type: Boolean }) readonly busy!: boolean
  @Prop({ type: Boolean }) readonly eager!: boolean
  @Prop({ type: Boolean }) readonly canGroup!: boolean
  @Prop({ type: Boolean }) readonly newlyFound!: boolean
  @Prop({ type: Boolean }) readonly offline!: boolean
  @Prop({ type: Boolean }) readonly noAccess!: boolean
  @Prop({ type: String }) readonly lastFile?: string | null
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

  /** Who the menu's stop is for, as a press would take it now. */
  stopTarget () {
    return cardStopTarget(this.tile.entry, this.tile.name, this.$store)
  }

  /**
   * The printer this card shows as Emergency stop is pressed. Sent from here, at once: no parent, question or busy card
   * stands between the press and the printer.
   */
  aimStop () {
    const { entry, name } = this.tile
    return Object.assign(() => pressCardStop(entry, name, this.$store), { printer: name })
  }

  /** The printer as it was when its place was held, or as it is. */
  get place (): PrinterTile {
    return placed(this.tile)
  }

  /** The menu's facts, with whether the open printer's session is there now. */
  get menuFacts (): ConnectionFacts & { sessionDown?: boolean, underWay?: boolean } {
    const facts = this.connectionFacts ?? this.facts
    const down = !!facts.active && sessionGone(this.$store?.state?.socket, !!this.$store?.getters?.['auth/getAuthenticated'])
    return down ? { ...facts, sessionDown: true, underWay: this.busy || openUnderWay() || !!activationState.switching } : facts
  }

  get menuListeners () {
    return Object.fromEntries(ACTIONS.map(action => [action, () => {
      if (action === 'rename') this.renameOpen = true
      else if (action === 'move' && this.canGroup && this.tile.entry.cloud) this.moveOpen = true
      else this.$emit('action', { id: action } satisfies HomeCardAction)
    }]))
  }

  connectIcon (route: ConnRoute) {
    if (this.busy || this.noAccess) return
    const row = connectionModel(this.connectionFacts ?? this.facts).routes.find(row => row.route === route)
    if (route === 'ble' && this.facts.bluetoothLinkUp && !this.facts.bluetoothCarrying) {
      return this.onConnectionAction({ route, kind: 'connect' })
    }
    if (row?.action) this.onConnectionAction({ route, kind: row.action.kind })
  }

  onConnectionAction (connection: { route: ConnRoute, kind: RowActionKind }) {
    this.$emit('action', { id: 'connection', connection } satisfies HomeCardAction)
  }

  onPreferRoute (routeMode: ConnMode) {
    this.setMenu(false)
    // Reopening a live route drops its socket and, for Bluetooth, hangs up the link.
    const facts = this.connectionFacts ?? this.facts
    const live = routeInUse(facts)
    if (routeMode === live && facts.drop?.route !== routeMode) {
      const id = this.tile.entry.cloud?.id ?? this.tile.entry.endpointId
      if (id && facts.sessionMode !== routeMode) {
        chooseRouteMode(id, routeMode)
        if (routeMode === 'cloud') chooseRelay(id)
      }
      return
    }
    this.$emit('action', { id: 'connection', routeMode } satisfies HomeCardAction)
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

  get printing () {
    return !this.offline && !this.noAccess && (this.tile.state === 'printing' || this.tile.state === 'paused')
  }

  get secondsLeft () {
    return this.printing ? this.tile.job?.secondsLeft ?? null : null
  }

  /** A printer this signed-in account linked (not a share to it): only its owner sees who it is shared with. */
  get ownsCloudPrinter () {
    const cloud = this.tile.entry.cloud
    return this.menuContext.signedIn && !!cloud && !cloud.shared && !this.tile.sharedBy
  }

  get connecting () {
    return this.busy || (!this.offline && !this.noAccess && ['connecting', 'reconnecting'].includes(this.tile.state))
  }

  get pill (): { label: string, tone: TileTone } {
    if (this.noAccess) return { label: 'No access', tone: 'warn' }
    if (this.tile.stale) return cardStatePill(this.tile)
    if (this.tile.state === 'unconfirmed') return cardStatePill(this.tile)
    if (this.busy) return { label: 'Connecting', tone: 'run' }
    if (this.offline) return { label: 'Offline', tone: 'off' }
    if (this.tile.state === 'unreachable') return unreachablePill(this.tile, this.reportedAt)
    return cardStatePill(this.tile)
  }

  /** Printers that report a percent but no time left (OctoPrint, Elegoo, the base adapter) have no timer pill: say it here. */
  get percentSuffix () {
    const percent = this.tile.job?.progress
    if (!this.printing || this.secondsLeft !== null || typeof percent !== 'number' || !Number.isFinite(percent)) return ''
    return ` · ${Math.max(0, Math.min(100, Math.round(percent)))}%`
  }

  get detail () {
    if (this.tile.stale && !this.noAccess) return this.tile.detail
    return this.baseDetail + this.percentSuffix
  }

  get hotspotRoute () {
    return this.tile.state === 'ready' && this.tile.detail.startsWith('Through hotspot') ? this.tile.detail : ''
  }

  get routeFreeTileDetail () {
    const detail = this.tile.detail.replace(/(?: · (?:on this network|connected locally|via Bluetooth))+$/, '')
    return /^(?:Connecting over the cloud(?:…|\.\.\.)|Available over the cloud)$/.test(detail) ? '' : detail
  }

  get baseDetail () {
    if (this.tile.state === 'unconfirmed') return this.tile.detail === this.tile.label ? '' : this.tile.detail
    if (this.noAccess) return 'Ask the owner to share it again.'
    if (this.offline) {
      const age = formatLastSeenAge(lastSeenSeconds(this.tile))
      const lastSeen = age ? `Last seen ${age}` : null
      const detail = [lastSeen, this.lastFile].filter(Boolean).join(' · ')
      const fallback = this.routeFreeTileDetail
      return detail || (fallback === 'Offline' ? '' : fallback)
    }
    if (this.tile.state === 'nearby' && this.facts.bluetoothCarrying) return ''
    // Frame 2.18: where it is, from what the tile and the facts already hold.
    const place = placeLine(this.tile, this.facts)
    if (place) return place
    if (this.tile.state === 'ready') return 'Ready'
    return this.tile.job?.file || this.routeFreeTileDetail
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
    padding: 10px 10px 10px;
    border-radius: var(--m3d-radius-md);
    background: var(--m3d-surface);
    transition: box-shadow var(--m3d-motion-slower) var(--m3d-ease-standard);
  }

  .hcard:hover, .hcard:focus-within, .hcard--menu { z-index: 3; }
  // Above the other cards' own ⋯, so nothing lies over the menu's last entry, Emergency stop (KAN-12956).
  .hcard.hcard--menu { z-index: 8; }
  .hcard--found { box-shadow: 0 0 0 1.5px var(--m3d-accent); transition: none; }

  .hcard__save { position: relative; z-index: 2; }
  .hcard .hcard__mark { position: absolute; top: 14px; left: 14px; }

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
    // Storyboard 2.1: the picture box is 212 px tall at every card width, 10 px inside the card.
    height: 212px;
    overflow: hidden;
    border-radius: 14px;
    background: var(--m3d-surface-2);
  }

  // Centre the 5:4 still in the desktop well.
  .hcard__media :deep(.printer-still__img) {
    width: min(100%, 265px);
    height: auto;
    aspect-ratio: 5 / 4;
  }

  @media (max-width: 599px) {
    .hcard__media :deep(.printer-still__img) {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
  }

  .hcard__timer {
    position: absolute;
    // 4 px inside the picture box: 14 px from the card's corner (storyboard 2.1).
    top: 4px;
    right: 4px;
    transition: right var(--m3d-motion-fast) var(--m3d-ease-standard);
  }

  // The route icons share the detail line, 22 px circles 3 px apart at its right edge (storyboard 2.1, Jack D-321).
  // The detail text takes the rest of the line and truncates before them.
  .hcard__line {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    height: 22px;
  }

  .hcard__line .hcard__detail {
    flex: 1 1 0;
    min-width: 0;
  }

  .hcard__meta .hcard__routes {
    display: flex;
    flex: none;
    align-items: center;
    // 24px targets whose centres are as far apart as the storyboard's 22px circles, 3px apart (WCAG 2.5.8).
    gap: 1px;
    width: fit-content;
    height: 22px;
    margin-left: auto;
  }

  .hcard__routes :deep(.route-ic) {
    min-width: 24px;
    min-height: 24px;
    margin: -1px 0;
  }

  // 14 px inside the card, 14 px under the picture box's own 10 px, 16 px under the last row.
  .hcard__meta {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 24px 4px 6px;
  }

  .hcard__title {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    min-width: 0;
    min-height: 22px;

    h3 {
      overflow: hidden;
      margin: 0;
      font: 600 17px var(--m3d-font-title);
      letter-spacing: -0.01em;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  }

  // In the bottom of the picture well so a dated reading never moves the next card.
  .hcard__reading {
    position: absolute;
    top: 218px;
    left: 14px;
    right: 14px;
    transform: translateY(-100%);
    display: grid;
    justify-items: start;
    padding: 6px 10px;
    border-radius: 10px;
    background: var(--m3d-surface);
    color: var(--m3d-text-muted);
    font-size: 12px;
    line-height: 1.4;
    overflow-wrap: anywhere;

    .tone-pill {
      height: auto;
      min-height: 24px;
      white-space: normal;
    }
  }

  .hcard__detail {
    display: flex;
    align-items: center;
    min-height: 22px;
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

  .hcard__more {
    position: absolute;
    z-index: 3;
    top: 12px;
    right: 12px;
    display: grid;
    place-items: center;
    width: 34px;
    height: 34px;
    border-radius: var(--m3d-radius-pill);
    background: var(--m3d-surface);
    color: var(--m3d-text);
    font-size: 17px;
  }

  // Always there: they are the way to the stop.
  .hcard .hcard__timer { right: 44px; }
  .hcard--menu .hcard__more { box-shadow: 0 0 0 1.5px var(--m3d-accent); }

  // The way to the stop: finger-sized on a touch screen (KAN-12956).
  @media (max-width: 599px), (pointer: coarse) {
    .hcard .hcard__more { width: 44px; height: 44px; }
    .hcard .hcard__timer { right: 52px; }
  }

  @media (prefers-reduced-motion: reduce) {
    .hcard, .hcard__timer { transition: none; }
  }

  html.m3d-reduced-motion .hcard,
  html.m3d-reduced-motion .hcard__timer { transition: none; }
</style>
