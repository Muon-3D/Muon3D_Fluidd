<template>
  <div
    v-if="reason || remakingSheet || droppedSheet || lostSheet || cloudFallback"
    class="ble-fallback"
    role="status"
    aria-live="polite"
    data-tid="bluetooth-fallback"
  >
    <frame-icon
      name="wifi"
      class="ble-fallback__icon"
    />
    <div class="ble-fallback__text">
      <template v-if="remakingSheet">
        <strong data-tid="bluetooth-remaking">Reconnecting to {{ remakingSheet.name }}…</strong>
        <span>{{ remakingSheet.line }}</span>
      </template>
      <template v-else-if="droppedSheet">
        <strong>Bluetooth dropped</strong>
        <span data-tid="bluetooth-dropped-reason">{{ droppedSheet.reason }} Choose how to connect to {{ droppedSheet.name }}.</span>
        <span
          v-if="droppedSheet.retrying"
          data-tid="bluetooth-dropped-retrying"
        >Trying Bluetooth again…</span>
      </template>
      <template v-else-if="lostSheet">
        <strong data-tid="route-lost-title">{{ lostSheet.title }}</strong>
        <span>Choose how to connect to {{ lostSheet.name }}.</span>
      </template>
      <template v-else-if="cloudFallback">
        <strong data-tid="auto-cloud-fallback">Auto is using the cloud</strong>
        <span v-if="lanTrials">The local connection kept dropping. Auto will try it again.</span>
        <span v-else>The local connection kept dropping. Choose Local network in Connection to try again.</span>
      </template>
      <template v-else>
        <strong>Bluetooth didn't connect, using the cloud instead</strong>
        <span>{{ reason }}</span>
      </template>
    </div>
    <div
      v-if="lostSheet && !droppedSheet && !remakingSheet"
      class="ble-fallback__actions"
    >
      <button
        v-for="choice in lostSheet.choices"
        :key="choice.id"
        type="button"
        :data-tid="`route-lost-${choice.id}`"
        @click="chooseAfterLoss(choice.id)"
      >
        {{ choice.label }}
      </button>
    </div>
    <div
      v-if="droppedSheet && !remakingSheet"
      class="ble-fallback__actions"
    >
      <button
        v-for="choice in droppedSheet.choices"
        :key="choice.id"
        type="button"
        :data-tid="`bluetooth-dropped-${choice.id}`"
        :disabled="droppedSheet.retrying"
        @click="choose(choice.id)"
      >
        {{ choice.label }}
      </button>
    </div>
  </div>
</template>

<script lang="ts">
import Vue from 'vue'
import { Component, Mixins, Watch } from 'vue-property-decorator'
import PrinterEntriesMixin from '@/mixins/printer-entries'
import { AddressChecks } from '@/services/muon-cloud/address-check'
import { cloudApi } from '@/services/muon-cloud/api'
import { triesOf, noteNameTry } from '@/services/muon-cloud/secure-tries'
import { probeSecureApi } from '@/services/muon-cloud/connect-in-place'
import { canTrialLanBesideLive } from '@/services/muon-cloud/auto-local'
import { cloudState } from '@/services/muon-cloud/state'
import { wtTargetById } from '@/services/muon-cloud/wt-route'
import { cancelSetupLook, holdForSetup, resumeAfterSetup, setupHolds } from '@/services/muon-setup/connection'
import { switchBusy } from '@/services/muon-cloud/switch-busy'
import { activationState, openUnderWay } from '@/services/muon-cloud/activate'
import { discoverPrinters, lanAddresses } from '@/services/muon-cloud/discovery'
import { activeSlug } from '@/services/printer-pages'
import { printerAwaited } from '@/services/system/restart'
import { offlineScreen } from '@/services/updates/model'
import { updateWatch } from '@/services/updates/watch'
import { isManagedApiUrl } from '@/services/muon-cloud/origin'
import { noteOpenStarted, onOpenStarted } from '@/services/printer-pages/generation'
import { onStopPressed } from '@/services/print-start/interrupt'
import { networkState, onNetworkBack } from '@/services/connection/network'
import { stopRunning } from '@/services/control/stop-running'
import { stopsOver } from '@/services/control/after-stops'
import type { DirectoryEntry } from '@/services/muon-cloud/directory'
import {
  remoteRouteKind,
  bluetoothDeviceFor,
  bluetoothDropped,
  bluetoothDroppedAt,
  bluetoothFellBack,
  bluetoothLinkLost,
  clearBluetoothDropped,
  droppedBluetoothPrinters,
  printerHungUp
} from '@/services/muon-ble/link'
import { bluetoothProgressText } from '@/services/muon-ble/progress'
import { nearbyState } from '@/services/muon-ble/nearby'
import { webBluetooth } from '@/services/muon-ble/webBluetooth'
import {
  AUTO_ORDER,
  AutoRouteWaits,
  autoMove,
  autoAwaiting,
  autoRetry,
  autoRetryDelay,
  beginOpen,
  dropChoices,
  endOpen,
  openInFlight,
  onTryAgain,
  retryAuto,
  nextAutoSeen,
  noteRelayLost,
  relayLostAt,
  relayTrusted,
  chooseRouteMode,
  routeMode,
  userOpenTarget,
  type AutoMove,
  type DropChoice,
  type Route,
  type RouteAvailability
} from '@/services/muon-cloud/route-choice'

/** How long auto mode waits on a route change before acting on it: a blip is not a change. */
export const AUTO_SETTLE_MS = 3_000
/** How often auto mode looks for a better route than the one it is on. */
export const AUTO_LOOK_MS = 1_000
/** A session that dropped is left to reconnect itself this long before auto mode moves it. */
export const AUTO_DROP_GRACE_MS = 15_000
/** KAN-14566: room for three ten-second connections and their retries. One roam is not a pattern. */
const DROP_WINDOW_MS = 45_000
const REPEATED_DROPS = 3
/** What the page's own reconnecting gets where the printer has just been heard, before another way is taken. */
export const RECONNECT_HERE_MS = 5_000
/** A failed or ineffective automatic move after a real drop waits at most this long (the next may be sooner). */
export const AUTO_DROP_RETRY_MAX_MS = 30_000
/**
 * How long a moved-to session must live before the move counts as worked. A way that opens and drops at once would
 * otherwise start the backoff afresh each time and be redialled for ever.
 */
export const AUTO_MOVE_PROVEN_MS = 10_000
/** The waits before each try to make a lost Bluetooth link again. */
export const REMAKE_AFTER_MS = [0, 2_000, 5_000]
/** How often auto mode asks whether the printer answers on this network, when it is not on it. */
export const AUTO_DISCOVER_MS = 30_000

interface LostSheet {
  id: string;
  name: string;
  title: string;
  choices: Array<{ id: Route | 'auto', label: string }>;
}

interface DroppedSheet {
  id: string;
  name: string;
  reason: string;
  choices: DropChoice[];
  retrying: boolean;
}

/**
 * The connection sheet over every page (KAN-1396, KAN-1913, KAN-2080):
 *
 * - The Bluetooth route the person chose dropped. Control does not move the
 *   session anywhere on its own: it says "Bluetooth dropped" and offers
 *   Connect on local network (only when this page can reach it there),
 *   Connect via cloud, and Try Bluetooth again. Bluetooth coming back (the
 *   radio on again, or the printer heard again) tries it again by itself. A
 *   try that fails leaves the sheet up with the same three choices.
 * - Auto mode (plain Connect): keeps the session on the best route there is,
 *   local network, then cloud, then Bluetooth, and moves back up when a
 *   better one returns.
 *
 * The drop is not assumed to be the radio going away: the link can stay up
 * while carrying nothing (the bench, 12 Nov), so the words say what was seen.
 */
@Component({})
export default class BluetoothFallbackBanner extends Mixins(PrinterEntriesMixin) {
  retrying = false
  /** When Bluetooth was last seen coming back, so one return gives one automatic try. */
  lastReturn = 0
  autoTimer: ReturnType<typeof setInterval> | null = null
  /** The move auto mode is waiting to make, and since when. */
  pendingMove: { id: string, to: Route, since: number } | null = null
  lastDiscover = 0

  get reason (): string | null {
    const id = cloudState.activePrinterId
    return id ? bluetoothFellBack(id) : null
  }

  cloudAfterDrops: string | null = null

  get lanTrials (): boolean {
    return canTrialLanBesideLive()
  }

  get cloudFallback (): boolean {
    const key = this.cloudAfterDrops
    return !!key && this.autoId?.toLowerCase() === key && this.currentRoute(key) === 'cloud'
  }

  /** The printer whose dropped route the sheet is about: the open one first, else any. */
  get droppedId (): string | null {
    const active = cloudState.activePrinterId
    if (active && bluetoothDropped(active)) return active
    return droppedBluetoothPrinters()[0] ?? null
  }

  get allEntries (): DirectoryEntry[] {
    const d = this.directory
    return [...d.cloud, ...d.local, ...d.found]
  }

  entryFor (id: string | null): DirectoryEntry | null {
    if (!id) return null
    const lower = id.toLowerCase()
    return this.allEntries.find(e => e.cloud?.id.toLowerCase() === lower || e.endpointId?.toLowerCase() === lower) ?? null
  }

  lanReachable (e: DirectoryEntry | null): boolean {
    // The same local-route logic as Connect locally. A 'tab' route opens a page only on a click, so it is no automatic way in.
    if (!e) return false
    const kind = this.localRouteFor(e).kind
    return kind === 'lan' || kind === 'secure'
  }

  get droppedSheet (): DroppedSheet | null {
    const id = this.droppedId
    if (!id) return null
    const reason = bluetoothDropped(id)
    if (!reason) return null
    // Auto mode moves on by itself; the sheet is for a route the person chose,
    // and for auto mode with nowhere left to go.
    if (routeMode(id) === 'auto' && this.availability(id).cloud) return null
    const e = this.entryFor(id)
    return {
      id,
      name: e?.name ?? 'the printer',
      reason,
      choices: dropChoices(this.lanReachable(e), cloudState.printers.some(p => p.id.toLowerCase() === id.toLowerCase())),
      retrying: this.retrying
    }
  }

  /**
   * A route the person chose (local network or Muon3D) that was carrying the open printer is gone
   * (KAN-1913): Control never moves the session on its own, so it says so and offers the others and Auto.
   */
  get lostSheet (): LostSheet | null {
    const lost = this.heldLost
    if (!lost || routeMode(lost.id) !== lost.route || this.droppedSheet) return null
    const e = this.entryFor(lost.id)
    const there = this.availability(lost.id)
    const choices: LostSheet['choices'] = []
    if (lost.route !== 'lan' && there.lan) choices.push({ id: 'lan', label: 'Connect on local network' })
    if (lost.route !== 'cloud' && there.cloud) choices.push({ id: 'cloud', label: 'Connect via cloud' })
    if (there.ble) choices.push({ id: 'ble', label: 'Connect over Bluetooth' })
    choices.push({ id: 'auto', label: 'Use Auto' })
    return { id: lost.id, name: e?.name ?? 'the printer', title: `${lost.route === 'lan' ? 'Local network' : 'The cloud'} isn't reachable`, choices }
  }

  async chooseAfterLoss (choice: Route | 'auto') {
    const sheet = this.lostSheet
    if (!sheet) return
    const e = this.entryFor(sheet.id)
    if (!e) return
    this.clearHeld()
    if (choice === 'auto') {
      // Auto takes it from here: the best route there is, after its usual settle.
      retryAuto(sheet.id)
      chooseRouteMode(sheet.id, 'auto')
      this.autoSeen = sheet.id
      return
    }
    if (choice === 'lan') return this.connectLocal(e)
    if (choice === 'cloud') return this.connectCloud(e, 'relay')
    const device = e.nearby?.device
    return device ? this.connectCloud(e, device) : this.connectOverBluetooth(e)
  }

  /** The chosen route (lan or cloud) the open printer was last seen on, and when it was first seen gone. */
  heldSeen: { id: string, route: 'lan' | 'cloud' } | null = null
  heldDownSince = 0
  heldLost: { id: string, route: 'lan' | 'cloud' } | null = null

  clearHeld () {
    this.heldSeen = null
    this.heldDownSince = 0
    this.heldLost = null
  }

  /** Watches a held local or Muon3D route: seen carrying, then gone for longer than a blip, is a drop. */
  trackHeld () {
    const open = cloudState.activePrinterId ?? this.localOpenId
    const seen = this.heldSeen
    if (open && seen && open.toLowerCase() !== seen.id.toLowerCase()) this.clearHeld()
    const id = open ?? this.heldSeen?.id ?? null
    const mode = routeMode(id)
    if (!id || (mode !== 'lan' && mode !== 'cloud')) return this.clearHeld()
    const target = userOpenTarget()
    // The person opened another printer: this one is theirs to leave.
    if (!open && target && target !== id.toLowerCase() && !target.startsWith('address:')) return this.clearHeld()
    const route = open ? this.currentRoute(id) : null
    if (route === mode) {
      this.heldSeen = { id, route: mode }
      this.heldDownSince = 0
      this.heldLost = null
      return
    }
    if (!this.heldSeen || route !== null) return
    if (!this.heldDownSince) this.heldDownSince = Date.now()
    if (Date.now() - this.heldDownSince >= AUTO_SETTLE_MS && !this.busyKey && !activationState.switching && !this.retrying) {
      this.heldLost = { ...this.heldSeen }
    }
  }

  async choose (choice: DropChoice['id']) {
    const sheet = this.droppedSheet
    if (!sheet) return
    const e = this.entryFor(sheet.id)
    if (!e) return
    if (choice === 'lan') return this.connectLocal(e)
    if (choice === 'cloud') return this.connectCloud(e, 'relay')
    return this.tryBluetoothAgain(sheet.id)
  }

  async tryBluetoothAgain (id: string, automatic = false) {
    const e = this.entryFor(id)
    const device = bluetoothDeviceFor(id) ?? e?.nearby?.device ?? null
    if (!e || (this.retrying && !this.moving)) return
    if (automatic) {
      if (!device || this.moving || openInFlight() || switchBusy(this.radioAction(id))) return
      this.retrying = true
      try {
        if (await this.retryRadio(id, e, device)) this.noteAutoRetry(id, !!bluetoothDropped(id))
      } finally {
        this.retrying = false
      }
      return
    }
    retryAuto(id)
    this.retrying = true
    beginOpen()
    try {
      if (device) await this.connectCloud(e, device)
      else await this.connectOverBluetooth(e)
    } finally {
      this.retrying = false
      endOpen()
    }
  }

  radioAction (id: string) {
    return cloudState.activePrinterId?.toLowerCase() === id.toLowerCase() &&
      isManagedApiUrl(this.$store.state.config?.apiUrl) && bluetoothDropped(id)
      ? 'reconnect'
      : 'move'
  }

  /** KAN-14567: a radio retry is also automatic, even for a held Bluetooth choice. */
  async retryRadio (id: string, e: DirectoryEntry, device: NonNullable<ReturnType<typeof bluetoothDeviceFor>>) {
    const action = this.radioAction(id)
    if (openInFlight() || switchBusy(action)) return false
    const { move, finish } = this.startMove(id.toLowerCase(), 'ble')
    move.controller.reconnect = action === 'reconnect'
    try {
      await this.connectCloud(e, device, routeMode(id) === 'auto', false, move.controller)
      return !move.controller.signal.aborted
    } finally {
      if (!move.controller.signal.aborted) finish()
    }
  }

  // -- a lost link is made again by itself -----------------------------------

  /** The printer whose lost link is being made again, and what it is called. */
  remaking: { id: string, name: string } | null = null
  cancelRemake: (() => void) | null = null

  get remakingSheet (): { name: string, line: string } | null {
    return this.remaking && {
      name: this.remaking.name,
      line: bluetoothProgressText(this.remaking.name) ?? 'The Bluetooth connection was lost. The page keeps its last view.'
    }
  }

  /**
   * Whether the link to `id` may be made again with no press: it was lost, the browser still has the device, the radio is on,
   * it is the printer the person is on, and it did not hang up itself (then the place may be another device's by now).
   */
  mayRemake (id: string): boolean {
    const lower = id.toLowerCase()
    const here = lower === cloudState.activePrinterId?.toLowerCase() || lower === userOpenTarget()
    return here && bluetoothLinkLost(id) && !!bluetoothDeviceFor(id) && !this.radioOff && !printerHungUp(id)
  }

  /**
   * KAN-13413, Jack, 24 Dec 2026: a link lost while somebody was on the printer left them with "Bluetooth dropped" and a
   * button to press. It is the same way again, so nobody has to choose it: up to three times, then the choices as before.
   * Only the connection is made again. What was asked over the lost one is not: a start, heat or a move never repeats itself.
   */
  @Watch('droppedId')
  async onDropped (id: string | null) {
    if (!id || this.remaking || this.retrying || activationState.switching || !this.mayRemake(id)) return
    const name = (this.entryFor(id)?.name ?? 'the printer').split(/\s*·\s*/)[0]
    const mine = this.remaking = { id, name }
    try {
      for (const wait of REMAKE_AFTER_MS) {
        // KAN-14567: the wait belongs to this page, just like the open on either side.
        if (wait && !await new Promise<boolean>(resolve => {
          const timer = setTimeout(() => { this.cancelRemake = null; resolve(true) }, wait)
          this.cancelRemake = () => { clearTimeout(timer); this.cancelRemake = null; resolve(false) }
        })) return
        // A stop pressed as the link was lost may be going out over the connection a new one would replace.
        if (stopRunning() && !await stopsOver(() => !!bluetoothDropped(id))) return
        const e = this.entryFor(id)
        const device = bluetoothDeviceFor(id)
        // Back already, or the person chose another way or printer.
        if (!bluetoothDropped(id) || (this as unknown as { _isDestroyed?: boolean })._isDestroyed || !e || !device || !this.mayRemake(id)) return
        if (holdForSetup('dropped', () => this.droppedId === id && this.onDropped(id), this.radioAction(id))) return
        if (!await this.retryRadio(id, e, device)) return
        if (!bluetoothDropped(id)) return
      }
    } finally {
      if (this.remaking === mine) this.remaking = null
    }
  }

  /** Per printer: how many automatic tries failed in a row, and when the next may run. */
  retryFailures: Record<string, number> = {}
  retryNotBefore: Record<string, number> = {}

  /** An automatic try ended: a failed one waits longer each time (30 s, 60 s, 120 s ... up to 10 min). */
  noteAutoRetry (id: string, failed: boolean) {
    const key = id.toLowerCase()
    if (!failed) {
      Vue.delete(this.retryFailures, key)
      Vue.delete(this.retryNotBefore, key)
      return
    }
    const failures = (this.retryFailures[key] ?? 0) + 1
    Vue.set(this.retryFailures, key, failures)
    Vue.set(this.retryNotBefore, key, Date.now() + autoRetryDelay(failures))
  }

  /**
   * Whether Bluetooth coming back may retry `id` by itself: only for the printer
   * that is open (or the one the person is opening), never for one they left,
   * and not before its backoff has passed.
   */
  mayAutoRetry (id: string, now = Date.now()): boolean {
    const lower = id.toLowerCase()
    const open = cloudState.activePrinterId?.toLowerCase() ?? null
    const target = userOpenTarget()
    if (lower !== open && lower !== target) return false
    return now >= (this.retryNotBefore[lower] ?? 0)
  }

  // -- Bluetooth coming back -------------------------------------------------

  /** The newest sign that Bluetooth is back for the dropped printer: the radio on, or the printer heard. */
  get bluetoothBackAt (): number {
    const id = this.droppedId
    if (!id || this.radioOff) return 0
    const heard = nearbyState.printers
      .filter(p => p.endpointId?.toLowerCase() === id.toLowerCase())
      .reduce((latest, p) => Math.max(latest, p.heardAt), 0)
    const radioBack = this.radioOff ? 0 : this.radioOnAt
    const back = Math.max(heard, radioBack)
    return back > bluetoothDroppedAt(id) ? back : 0
  }

  radioOnAt = 0
  /** The radio as this sheet last heard it: the Printers page's own listener stops when it closes. */
  radioHeard: 'on' | 'off' | null = null

  get radioOff (): boolean {
    return (this.radioHeard ?? nearbyState.radio) === 'off'
  }

  get radio () {
    return nearbyState.radio
  }

  @Watch('radio')
  onRadio (now: string, before: string) {
    if (now === 'on' && before === 'off') this.radioOnAt = Date.now()
  }

  onAvailability (event: Event) {
    const value = (event as Event & { value?: boolean }).value
    if (typeof value !== 'boolean') return
    const was = this.radioHeard ?? nearbyState.radio
    this.radioHeard = value ? 'on' : 'off'
    if (value && was !== 'on') this.radioOnAt = Date.now()
  }

  @Watch('bluetoothBackAt')
  onBluetoothBack (at: number) {
    const sheet = this.droppedSheet
    if (!at || at <= this.lastReturn || !sheet) return
    if (!sheet.choices.some(c => c.id === 'ble')) return
    if (!this.mayAutoRetry(sheet.id)) return
    if (holdForSetup('radio', () => {
      if (this.droppedId === sheet.id) this.onBluetoothBack(this.bluetoothBackAt)
    }, this.radioAction(sheet.id))) return
    this.lastReturn = at
    this.tryBluetoothAgain(sheet.id, true)
  }

  /** The person opened a printer: every other printer's dropped route is forgotten, with its automatic tries. */
  @Watch('userTarget')
  onUserTarget (target: string | null) {
    if (!target) return
    for (const id of droppedBluetoothPrinters()) {
      if (id.toLowerCase() !== target) clearBluetoothDropped(id)
    }
  }

  get userTarget (): string | null {
    return userOpenTarget()
  }

  // -- auto mode -------------------------------------------------------------

  availability (id: string): RouteAvailability {
    const e = this.entryFor(id)
    return {
      lan: this.lanReachable(e) || (!!e && !!wtTargetById(id)),
      // The list says online for up to its poll after the relay is gone: not while the relay just failed.
      cloud: !!e?.cloud?.online && relayTrusted(relayLostAt(e.cloud.id), cloudState.printersAsOf, Date.now()),
      ble: (!!e?.nearby || !!bluetoothDeviceFor(id)) && !this.radioOff
    }
  }

  /**
   * Whether the printer `id` was heard on the local network since its session was lost. That it was seen there before says
   * nothing: it may be restarting, off, or somewhere else (KAN-14142). A secure name is asked as it is opened.
   */
  heardSince (id: string): boolean {
    const lost = this.lastLive
    const e = this.entryFor(id)
    if (!e || !lost || lost.id.toLowerCase() !== id.toLowerCase() || this.localRouteFor(e).kind !== 'lan') return true
    return e.lan?.endpointId?.toLowerCase() === id.toLowerCase() && (e.lan?.health?.checkedAt ?? 0) > (lost.lostAt ?? lost.at)
  }

  /** Since when the printer has been heard where the page is still trying; 0 while it is not. */
  hereSince = 0

  /** The socket goes on trying the very address at which the printer was heard. */
  stillTrying (e: DirectoryEntry | null): boolean {
    try {
      const at = new URL(this.$store.state.config?.apiUrl ?? '').host
      return !!this.$store.state.socket?.connecting && !!e?.lan && lanAddresses(e.lan).includes(at)
    } catch {
      return false
    }
  }

  /** The printer is away because a restart, a shut down or an install was asked for: nothing opens it anew meanwhile. */
  awaited (route: Route | null): boolean {
    const planned = printerAwaited(this.$store.state.config?.apiUrl ?? '', !!route)
    return planned || (!route && updateWatch.printer === (activeSlug() ?? '') && offlineScreen(updateWatch.remembered, updateWatch.now, updateWatch.answered) === 'updating')
  }

  /** The printer auto mode looks after: the open one, when it was opened with plain Connect. */
  get autoId (): string | null {
    const active = cloudState.activePrinterId
    if (active) return routeMode(active) === 'auto' ? active : null
    const id = this.localOpenId
    if (id) return routeMode(id) === 'auto' ? id : null
    // A route that died takes the open printer with it (a failed reopen clears
    // it): the printer auto mode was looking after still needs a route.
    const seen = this.autoSeen
    // A new address can open before the next look forgets the previous printer (KAN-14549).
    if (seen && this.userTarget && this.userTarget !== seen.toLowerCase()) return null
    return seen && routeMode(seen) === 'auto' && (this.entryFor(seen) || this.lostHere) ? seen : null
  }

  /**
   * This is still the page of the printer last looked after, and its session is gone. A page the printer serves itself knows
   * its id from the search alone: once that finds it silent there is no entry left, and nobody would look for it (KAN-14142).
   */
  get lostHere (): boolean {
    const { socket, config } = this.$store.state
    return !socket?.open && !!config?.apiUrl && this.autoSeenAt === config.apiUrl
  }

  /** The printer open on the local network, if any. */
  get localOpenId (): string | null {
    const local = this.allEntries.find(e => e.active === 'local')
    return local?.cloud?.id ?? local?.endpointId ?? null
  }

  /** The printer auto mode last looked after, so it is still looked after when its session is gone. */
  autoSeen: string | null = null
  /** The address the page had then. */
  autoSeenAt: string | null = null

  /** The route the looked-after printer's session was on at the last look, to see the relay go. */
  lastLook: { id: string, route: Route | null, deferredAt?: number } | null = null

  /** Another account, or none: the printer auto mode looked after is not theirs to be dialled. */
  get accountId (): string | null {
    return cloudState.account?.id ?? null
  }

  @Watch('accountId')
  onAccountChanged () {
    autoRetry.current = null
    this.lastLive = null
    this.autoSeen = null
    this.lastLook = null
    this.recentDrops = null
    this.cloudAfterDrops = null
    this.resetBackoff()
  }

  /**
   * Another printer to look after, or none (Auto off, a way picked by hand, signed out): what was still being judged
   * or awaited for any other is left without a verdict.
   */
  @Watch('autoId')
  onAutoId (id: string | null) {
    const key = id?.toLowerCase()
    if (this.moving && this.moving.key !== key) {
      const old = this.moving.key
      this.moving.cancel?.()
      Vue.delete(this.moveNotBefore, old)
    }
    if (this.failedDial?.key !== key) this.failedDial = null
    if (this.recentDrops?.key !== key) this.recentDrops = null
    if (this.cloudAfterDrops !== key) this.cloudAfterDrops = null
    if (this.trial && this.trial.key !== key) this.dropTrial()
    for (const other of Object.keys(this.awaitingLive)) {
      if (other === key) continue
      this.restoreWait(other, this.awaitingLive[other].before)
      Vue.delete(this.awaitingLive, other)
    }
  }

  /** A move left without a verdict: its printer waits as long as it did before that move began. */
  restoreWait (key: string, before: number | undefined) {
    if (before === undefined) Vue.delete(this.moveNotBefore, key)
    else Vue.set(this.moveNotBefore, key, before)
  }

  dropTrial () {
    if (this.trial) this.restoreWait(this.trial.key, this.trial.before)
    this.trial = null
  }

  /**
   * The route the open printer's session is on, or null when it is down. Decided from what the live session is
   * (its API address), not from a leftover active-printer id restored from storage (KAN-9451): a session on the
   * printer's own address is the local network whatever id was saved.
   */
  currentRoute (id: string): Route | null {
    const state = this.$store.state
    const live = !!state.socket?.open
    const active = cloudState.activePrinterId?.toLowerCase() === id.toLowerCase()
    if (active && bluetoothDropped(id)) return null
    if (!live) return null
    const apiUrl = state.config?.apiUrl
    if (apiUrl && !isManagedApiUrl(apiUrl)) return 'lan'
    return active ? remoteRouteKind(id) : 'lan'
  }

  /** The route a printer's session was last seen live on, and when: a short drop is not a change of route. */
  lastLive: { id: string, route: Route, at: number, lostAt?: number, brief?: 'once' | 'repeated' } | null = null
  openedAt = 0

  /** Actual losses, not looks. A retry lasting one look earns grace (KAN-14549), but cannot keep renewing it. */
  recentDrops: { key: string, route: Route, times: number[], failing: boolean } | null = null
  lastTickAt = 0

  noteDrop (key: string, route: Route, now: number) {
    const recent = this.recentDrops
    const last = recent?.key === key && recent.route === route && now - this.openedAt < AUTO_DROP_GRACE_MS ? recent : null
    const times = (last?.times ?? []).filter(at => now >= at && now - at <= DROP_WINDOW_MS)
    times.push(now)
    // Sub-second retries already share the countdown. Keep that rule for a brief retry of a confirmed session.
    const failing = times.length >= REPEATED_DROPS && (!!last?.failing || !this.justOpened(now))
    this.recentDrops = { key, route, times: times.slice(-REPEATED_DROPS), failing }
  }

  /** A sleeping device can miss both network events. Leave the socket its full grace on waking. */
  noticeClockGap (now: number) {
    const gap = now - this.lastTickAt
    if (this.lastTickAt && (gap < 0 || gap >= AUTO_DROP_GRACE_MS)) {
      // KAN-14566: keep the remaining waits, not deadlines on a clock now in the future.
      if (gap < 0) {
        this.routeWaits.shift(gap)
        for (const waits of [this.moveNotBefore, this.retryNotBefore]) {
          for (const key of Object.keys(waits)) waits[key] += gap
        }
        for (const waiting of Object.values(this.awaitingLive)) {
          waiting.at += gap
          if (waiting.before) waiting.before += gap
        }
        if (this.trial) {
          this.trial.since += gap
          if (this.trial.before) this.trial.before += gap
        }
        if (this.moving?.liveAt) this.moving.liveAt += gap
        if (this.moving?.before) this.moving.before += gap
        if (this.openedAt) this.openedAt += gap
        if (this.heldDownSince) this.heldDownSince += gap
        if (this.lastDiscover) this.lastDiscover += gap
        if (this.lastLive?.lostAt) this.lastLive.lostAt += gap
        this.lastReturn = 0
      }
      this.recentDrops = null
      this.pendingMove = null
      // A timer deferred during a brief open belongs to the old clock too.
      if (this.lastLook) this.lastLook = { id: this.lastLook.id, route: this.lastLook.route }
      this.hereSince = 0
      if (this.lastLive) this.lastLive = { ...this.lastLive, at: now, brief: undefined }
    }
    this.lastTickAt = now
  }

  /** The session has not lived a full look yet. A computer clock that was set back says nothing about that: such a session counts as old. */
  justOpened (now: number): boolean {
    const age = now - this.openedAt
    return age >= 0 && age < AUTO_LOOK_MS
  }

  /** KAN-14567: what each way has earned, independently of the short hold on a page that is down. */
  routeWaits = new AutoRouteWaits()

  /** Per printer: automatic connect tries that failed in a row, and when the next may run (KAN-9446). */
  moveFailures: Record<string, number> = {}
  moveNotBefore: Record<string, number> = {}
  stopNetworkWatch: (() => void) | null = null
  stopOpenWatch: (() => void) | null = null
  /** Until when a press on the stop holds off the address check, and only that. */
  proofUntil = 0
  stopProofWatch: (() => void) | null = null
  stopRetryWatch: (() => void) | null = null

  /** A press clears this printer's waits, including a trial which must not later put one back. */
  tryAgain (key: string) {
    if (this.remaking?.id.toLowerCase() === key) this.cancelRemake?.()
    if (this.moving?.key === key) this.moving.cancel?.()
    if (this.failedDial?.key === key) this.failedDial = null
    if (this.trial?.key === key) this.trial = null
    if (this.pendingMove?.id === key) this.pendingMove = null
    if (this.lastLive?.id.toLowerCase() === key) this.lastLive = null
    if (this.recentDrops?.key === key) this.recentDrops = null
    if (this.cloudAfterDrops === key) this.cloudAfterDrops = null
    if (autoRetry.current?.id === key) autoRetry.current = null
    this.routeWaits.clear(key)
    Vue.delete(this.awaitingLive, key)
    Vue.delete(this.moveFailures, key)
    Vue.delete(this.moveNotBefore, key)
    Vue.delete(this.retryFailures, key)
    Vue.delete(this.retryNotBefore, key)
  }

  /** The network is back: every backoff starts again, and the next look may try at once. */
  resetBackoff () {
    this.cancelRemake?.()
    this.moving?.cancel?.()
    this.failedDial = null
    this.recentDrops = null
    this.moveFailures = {}
    this.moveNotBefore = {}
    this.routeWaits = new AutoRouteWaits()
    this.awaitingLive = {}
    this.trial = null
    this.retryFailures = {}
    this.retryNotBefore = {}
    this.pendingMove = null
  }

  /**
   * The wait before the next automatic move after `failures` in a row. A live session that keeps being re-opened
   * backs off to 10 min; recovery from a real drop (no session) stays quick, 30 s at most.
   */
  moveDelay (failures: number, current: Route | null): number {
    const wait = autoRetryDelay(failures)
    return current === null ? Math.min(wait, AUTO_DROP_RETRY_MAX_MS) : wait
  }

  /**
   * Per printer: a move that reported success but has not been seen live yet. The open returns once HTTP answers; the
   * socket opens later, or not at all while a login is pending. Only a session seen live on the target is a success.
   */
  awaitingLive: Record<string, { to: Route, at: number, before?: number }> = {}

  /**
   * The move being opened now: since when its new way is live, and whether it was and has closed. It may do both before
   * the open returns.
   */
  moving: { key: string, to: Route, liveAt: number, dropped?: boolean, before?: number, controller: AutoMove, cancel: () => void } | null = null

  /** No socket at all on this way. Give another available way a turn before reopening the same address. */
  failedDial: { key: string, to: Route } | null = null

  /** A move whose session has been live, until it has lived long enough to count as worked. */
  trial: { key: string, to: Route, since: number, before?: number } | null = null

  /**
   * One verdict per move: worked once its session has lived AUTO_MOVE_PROVEN_MS, failed when it is gone before. The
   * first failure adds no wait of its own, so a single drop is retried after the usual grace; the next ones wait.
   */
  judgeTrial (id: string, now: number) {
    const key = id.toLowerCase()
    const trial = this.trial
    if (!trial || trial.key !== key) return
    const alive = this.currentRoute(id) === trial.to
    const proven = now - trial.since >= AUTO_MOVE_PROVEN_MS
    if (alive && !proven) return
    this.trial = null
    this.noteMoveResult(id, trial.to, alive && proven, true)
    if (!alive && this.moveFailures[key] === 1) Vue.delete(this.moveNotBefore, key)
  }

  get awaitingMove (): boolean {
    return Object.keys(this.awaitingLive).length > 0
  }

  @Watch('awaitingMove')
  onAwaitingMove (on: boolean) {
    autoAwaiting.on = on
  }

  get sessionOpen (): boolean {
    return !!this.$store.state.socket?.open
  }

  /**
   * A socket can open and close between looks. Record it on open even when the person chose Auto themselves
   * and there is no automatic move waiting for it. Until it opens, a move still has the time expireMoves allows. (KAN-14549)
   */
  @Watch('sessionOpen')
  onSessionOpen (open: boolean) {
    const id = this.autoId
    if (!id) return
    const key = id.toLowerCase()
    this.noticeClockGap(Date.now())
    const move = this.moving?.key === key ? this.moving : null
    if (!open) {
      // The time it has been live starts again if it opens again.
      if (move?.liveAt) Object.assign(move, { liveAt: 0, dropped: true })
      if (this.trial?.key === key) {
        // Another open took the session: that says nothing about the way.
        if (this.busyKey || activationState.switching || this.retrying || openInFlight()) return this.dropTrial()
        this.judgeTrial(id, Date.now())
      }
      const look = this.lastLook
      if (look?.route && look.id.toLowerCase() === key && networkState.online &&
        !this.busyKey && !activationState.switching && !this.retrying && !openInFlight() && !this.awaited(null)) {
        const lost = Date.now()
        this.noteDrop(key, look.route, lost)
        // A stable connection gets the whole grace, even if it closed just before the next look.
        if (this.lastLive?.id.toLowerCase() === key && lost - this.openedAt >= AUTO_DROP_GRACE_MS) this.lastLive.at = lost
      }
      // A local answer during that first open predates the loss, even if it came after the last look.
      if (this.lastLive?.id.toLowerCase() === key) this.lastLive.lostAt ??= Date.now()
      if (look?.deferredAt && look.route && look.id.toLowerCase() === key) {
        // Every look might land inside a short retry. Finish that look on close, never dial over an open socket.
        if (this.justOpened(Date.now())) return this.autoTick()
        this.lastLive = { id, route: look.route, at: look.deferredAt, lostAt: Date.now() }
      }
      return
    }
    // The way the last look saw is left behind now: a drop before the next look is this way's, not the relay's (KAN-13944).
    const route = this.currentRoute(id)
    this.lastLook = { id, route }
    if (!route) return
    this.failedDial = null
    this.openedAt = Date.now()
    if (move && route === move.to) Object.assign(move, { liveAt: this.openedAt, dropped: false })
    // KAN-14549: a retry can die between looks, or straddle one. Keep the first loss for grace and discovery.
    // A person's first brief open gets the countdown. Repeated brief opens alone earn only the usual settle time.
    const seen = this.lastLive
    if (this.awaitingLive[key]) {
      this.lastLive = { id, route, at: this.openedAt }
      this.settleMove(id, route)
    } else if (seen?.id.toLowerCase() !== key || seen.route !== route) {
      this.lastLive = { id, route, at: this.openedAt, brief: 'once' }
    } else if (seen.brief) seen.brief = 'repeated'
  }

  /** The session is live on `route`: a move that was waiting for it has worked, or (another route) has not. */
  settleMove (id: string, route: Route) {
    const key = id.toLowerCase()
    const waiting = this.awaitingLive[key]
    if (!waiting) return
    Vue.delete(this.awaitingLive, key)
    if (route !== waiting.to) return this.noteMoveResult(id, waiting.to, false)
    this.trial = { key, to: route, since: Date.now(), before: waiting.before }
  }

  /** A reported success never seen live within the hold counts as a failure and waits like one. */
  expireMoves (now: number) {
    for (const key of Object.keys(this.awaitingLive)) {
      const waiting = this.awaitingLive[key]
      if (now - waiting.at < AUTO_DROP_GRACE_MS) continue
      Vue.delete(this.awaitingLive, key)
      this.noteMoveResult(key, waiting.to, false)
    }
  }

  /** The route's login is pending (it answered, and wants a password): nothing re-opens it meanwhile. */
  get loginPending (): boolean {
    const store = this.$store
    return !!store.state.socket?.apiConnected && !store.getters['auth/getAuthenticated']
  }

  /** One automatic connect try ended: a failed one waits longer before the next. */
  noteMoveResult (id: string, to: Route, ok: boolean, seenLive = false) {
    const key = id.toLowerCase()
    if (ok) {
      this.routeWaits.clear(key, to)
      Vue.delete(this.moveFailures, key)
      Vue.delete(this.moveNotBefore, key)
      return
    }
    const failures = (this.moveFailures[key] ?? 0) + 1
    Vue.set(this.moveFailures, key, failures)
    const now = Date.now()
    this.routeWaits.failed(key, to, now)
    // No live session: pace the page's repeated opens as before. A failed side probe holds only its own way.
    if (this.currentRoute(id)) Vue.delete(this.moveNotBefore, key)
    else {
      if (!seenLive) this.failedDial = { key, to }
      Vue.set(this.moveNotBefore, key, now + this.moveDelay(failures, null))
    }
  }

  private readonly checks = new AddressChecks(id => cloudApi.addressCheck(id))
  private nextProbe = new Map<string, number>()

  // KAN-14835: only a ready, managed session for the same account printer
  // proves the relay. Neither its online flag nor a Bluetooth socket counts.
  checkAddress (id: string, now: number) {
    const state = this.$store.state
    if (!state.socket.ready || !isManagedApiUrl(state.config.apiUrl) || !this.accountId ||
        switchBusy() || document.visibilityState === 'hidden') return
    const printer = cloudState.printers.find(p => p.id.toLowerCase() === id)
    const entry = this.entryFor(id)
    const local = entry && this.localRouteFor(entry)
    if (!printer || local?.kind !== 'secure') return
    const tried = triesOf(id)
    if (tried.name === 'asking' || this.checks.waiting(id)) return
    if (tried.probed === local.name && tried.completed && now - tried.completed < 60000) {
      if (tried.name === 'unreachable' || tried.name === 'late') {
        this.checks.failed(id, printer.role)
      } else if (tried.name === 'reached') this.checks.answered(id)
      return
    }
    // On engines where WebSocket trials could obstruct a stop, only
    // recheck HTTP. Also refresh evidence during Auto's longer backoffs.
    if (now < (this.nextProbe.get(id) ?? 0)) return
    this.nextProbe.set(id, now + 60000)
    noteNameTry(id, probeSecureApi(local.name), local.name)
  }

  autoTick () {
    autoRetry.current = null
    this.noticeClockGap(Date.now())
    if (setupHolds()) return
    const resumed = resumeAfterSetup(() => openInFlight() || openUnderWay() || this.retrying)
    if (resumed) return resumed.catch(() => {})
    // No network on this device: nothing to probe. The 'online' event starts it again.
    if (!networkState.online) return
    this.trackHeld()
    const id = this.autoId
    this.autoSeen = nextAutoSeen(this.autoSeen, {
      autoId: id,
      otherOpen: !!(cloudState.activePrinterId || this.localOpenId),
      userTarget: userOpenTarget()
    })
    if (id) this.autoSeenAt = this.$store.state.config?.apiUrl ?? null
    // The relay went away under the session: the account's list does not know yet, so keep off it for a while.
    const route = id ? this.currentRoute(id) : null
    // Opening LAN deliberately closes the relay before the local socket comes up.
    if (id && this.lastLook?.id === id && this.lastLook.route === 'cloud' && route === null &&
      this.openingRoute !== 'lan' && this.awaitingLive[id.toLowerCase()]?.to !== 'lan') noteRelayLost(id)
    this.lastLook = id ? { id, route } : null
    // An open still running elsewhere (a page's own, on its way from Muon3D to the plain address) is not moved (KAN-12763).
    if (!id || this.busyKey || activationState.switching || this.retrying || this.loginPending || openInFlight()) {
      // The time a move may take runs out whatever else is going on.
      this.expireMoves(Date.now())
      this.pendingMove = null
      return
    }
    const now = Date.now()
    const key = id.toLowerCase()
    if (route === 'cloud' && now >= this.proofUntil) this.checkAddress(key, now)
    if (route === 'lan') this.checks.answered(key)
    if (route) this.settleMove(id, route)
    this.expireMoves(now)
    this.judgeTrial(id, now)
    if (route) {
      // Leave the open socket alone, but keep a pending fallback until it has lived a full look.
      if (this.justOpened(now)) {
        this.lastLook = { id, route, deferredAt: now }
        return
      }
      this.lastLive = { id, route, at: now }
      if (now - this.openedAt >= AUTO_DROP_GRACE_MS) {
        this.recentDrops = null
        this.routeWaits.clear(key, route)
      }
      if (route === 'lan') this.cloudAfterDrops = null
      if (route === 'lan' || (route === 'cloud' && this.pendingMove?.to === 'ble')) {
        if (this.recentDrops?.route === route && this.recentDrops.key === key) {
          // KAN-14566: let an available fallback settle across retries, never dial it over a live socket.
          if (this.pendingMove && !this.availability(id)[this.pendingMove.to]) this.pendingMove = null
          return
        }
      }
    }
    const seen = this.lastLive?.id.toLowerCase() === key ? this.lastLive : null
    const drops = this.recentDrops?.key === key && this.recentDrops.route === seen?.route ? this.recentDrops : null
    const grace = seen && !drops?.failing && seen.brief !== 'repeated' ? seen.at + AUTO_DROP_GRACE_MS : 0
    const current = route ?? (seen && now < grace ? seen.route : null)
    // This is what tells the page where its printer is now, and that it is gone: at once after a loss, then every 30 s. While
    // the printer is away the search asks for that one and the saved ones; nothing else may be left to wait there.
    const justLost = !route && seen && !drops?.failing && (seen.lostAt ?? seen.at) > this.lastDiscover
    if ((current !== 'lan' || !route) && (justLost || now - this.lastDiscover >= AUTO_DISCOVER_MS)) {
      this.lastDiscover = now
      discoverPrinters(false, { nearby: false, open: id }).catch(() => {})
    }
    const awaited = this.awaited(route)
    const available = this.availability(id)
    // The only thing of the address check that Auto sees (KAN-14835): the printer was asked to say its address again, its name
    // keeps the old one for a minute, and an open relay carries it meanwhile. Once the relay is lost the local network is as
    // open as ever: in everything else Auto changes over, waits and falls back as before (KAN-14760).
    if (route === 'cloud' && this.checks.waiting(key)) available.lan = false
    // KAN-14567: a long upgrade wait protects a working page only. Recovery keeps its short cap.
    if (route) {
      for (const way of AUTO_ORDER) {
        if (way !== route && this.routeWaits.waiting(key, way, now)) available[way] = false
      }
    }
    // KAN-14567: keep discovery and the person's choices. A barred trial must neither
    // earn a failure nor block the move from Bluetooth to cloud.
    const noLanTrial = this.sessionOpen && !this.lanTrials
    if (noLanTrial && route === 'ble' && available.cloud) available.lan = false
    if (!route && !this.heardSince(id)) available.lan = false
    // A name may stay listed even though its socket never opened. A different, eligible way
    // need not wait for that dial's retry. With no alternative, keep the short recovery cap.
    const failed = !route && this.failedDial?.key === key ? this.failedDial.to : null
    if (failed && AUTO_ORDER.some(way => way !== failed && available[way])) available[failed] = false
    const repeated = drops?.route === 'lan' && (drops.times.length === REPEATED_DROPS || seen?.brief === 'repeated')
    // KAN-14566: repeated relay losses must give the radio a turn even with a fresh online list.
    const failingCloud = drops?.route === 'cloud' && drops.failing && available.ble
    if (failingCloud) available.cloud = false
    if (repeated && (available.cloud || available.ble)) available.lan = false
    // Heard where the page is still trying: its own reconnecting is enough there, and keeps what is on the page. It tries at
    // once, and gets a moment before another way is taken; opening the printer anew at that address is none.
    // The moment runs from the first hearing: later ones do not make it longer.
    const here = !route && available.lan && this.stillTrying(this.entryFor(id))
    if (!here) this.hereSince = 0
    else {
      available.lan = false
      if (!this.hereSince) {
        this.hereSince = now
        Vue.$socket?.retryNow()
      }
    }
    // Let a fallback settle during socket grace. Only an upgrade may dial early.
    const upgrade = autoMove(current, available)
    const to = upgrade ?? autoMove(route, available)
    const lost = !route && !this.awaitingLive[key] ? seen : null
    if (!to) this.pendingMove = null
    else if (this.pendingMove?.id !== key || this.pendingMove.to !== to) {
      this.pendingMove = { id: key, to, since: now }
    }
    const retry = failed && to !== failed ? 0 : this.moveNotBefore[key] ?? 0
    const until = this.pendingMove
      ? Math.max(this.pendingMove.since + AUTO_SETTLE_MS, retry, upgrade ? 0 : grace, here ? this.hereSince + RECONNECT_HERE_MS : 0)
      : grace
    if (lost && (!to || now < until)) {
      // A close between looks can leave a fraction of a second. Show grace to the nearest second,
      // keeping one on screen until it actually expires. Never round the deadline itself.
      const seconds = (until - now) / 1000
      autoRetry.current = {
        id: key,
        route: lost.route,
        secondsLeft: seconds > 0 ? Math.max(1, until === grace ? Math.round(seconds) : Math.ceil(seconds)) : null,
        fallback: AUTO_ORDER.filter(r => r !== lost.route && available[r])
      }
    }
    // Let the settle clock run across short cloud retries. Only a gap can take LAN.
    if (to === 'lan' && noLanTrial) return
    if (awaited || !to || now < until || (!upgrade && current) || switchBusy()) return
    this.pendingMove = null
    const e = this.entryFor(id)
    if (!e) return
    // A local session the person started may never have had an automatic move to judge.
    if (repeated && to !== 'lan' && !this.routeWaits.waiting(key, 'lan', now)) this.routeWaits.failed(key, 'lan', now)
    if (failingCloud && to === 'ble' && !this.routeWaits.waiting(key, 'cloud', now)) this.routeWaits.failed(key, 'cloud', now)
    const before = this.moveNotBefore[key]
    // Held until it ends; a failure replaces this with the longer wait.
    const hold = now + this.moveDelay((this.moveFailures[key] ?? 0) + 1, route)
    Vue.set(this.moveNotBefore, key, hold)
    const { move, finish } = this.startMove(key, to, before)
    const { controller } = move
    this.trial = null
    const restore = () => this.restoreWait(key, move.before)
    controller.signal.addEventListener('abort', restore)
    let attempt: unknown
    if (to === 'lan') {
      attempt = this.connectLocal(e, { move: controller })
    } else if (to === 'cloud') {
      if (repeated) this.cloudAfterDrops = key
      attempt = this.openAuto(e, 'relay')
    } else {
      const device = bluetoothDeviceFor(id) ?? e.nearby?.device
      if (device) attempt = this.openAuto(e, device)
    }
    if (attempt === undefined) return controller.abort()
    this.failedDial = null
    // A move that ends live on another route than the one asked for did not move: it waits like a failure.
    Promise.resolve(attempt).catch(() => false).then(ok => {
      // Try again, a new choice or a network return invalidates late results on every route.
      controller.signal.removeEventListener('abort', restore)
      if (controller.signal.aborted || this.moving !== move) return
      // Taken over by another open that is still running: no verdict on the way.
      if (ok === undefined && this.busyKey) return restore()
      if (ok !== true) return this.noteMoveResult(id, to, false)
      // Opened (HTTP answered): the session is expected on `to`. Hold it as that route while the socket comes up,
      // and count the move a success only once it is seen live there (or a failure if it never is).
      const done = Date.now()
      this.lastLive = { id, route: to, at: done }
      // No longer the printer Auto looks after: nothing to judge or to await.
      if (this.autoId?.toLowerCase() !== key) return restore()
      // Already live there while the open ran: nothing is left to wait for.
      if (move.liveAt || move.dropped) {
        this.trial = { key, to, since: move.liveAt || done, before: move.before }
        return this.judgeTrial(id, done)
      }
      Vue.set(this.awaitingLive, key, { to, at: done, before: move.before })
      const live = this.currentRoute(id)
      if (live) this.settleMove(id, live)
    }).finally(() => {
      if (!controller.signal.aborted) finish()
    })
  }

  startMove (key: string, to: Route, before?: number) {
    // KAN-14567: one owner from the first HTTP question through activation. Release it
    // synchronously so App can reconnect in this same network-return event.
    const controller: AutoMove = new AbortController()
    noteOpenStarted(true)
    const move = { key, to, before, liveAt: 0, dropped: false, controller, cancel: () => controller.abort() }
    this.moving = move
    beginOpen()
    const offStop = onStopPressed(() => { if (!controller.taken) controller.abort() })
    const finish = () => {
      controller.signal.removeEventListener('abort', finish)
      offStop()
      if (this.moving === move) this.moving = null
      endOpen()
    }
    controller.signal.addEventListener('abort', finish)
    return { move, finish }
  }

  /** An auto-mode move: the same open as a chosen route, but the choice stays auto. */
  openAuto (e: DirectoryEntry, route: Parameters<PrinterEntriesMixin['connectCloud']>[1]) {
    // `auto`: the open moves the session but records no choice (no held mode, no kept relay choice).
    return this.connectCloud(e, route, true, false, this.moving?.controller)
  }

  /** The switcher closes after an open; here there is nothing to close. */
  afterOpen () {}

  mounted () {
    this.autoTimer = setInterval(() => this.autoTick(), AUTO_LOOK_MS)
    this.stopOpenWatch = onOpenStarted(() => {
      this.cancelRemake?.()
      this.moving?.cancel()
    }, true)
    // KAN-14835: the stop can still hear a conflicting identity after its last send. No address check through the longest
    // press (10 s) and its final identity read (1 s). The route itself is held by nothing but a running stop (switchBusy)
    // and never by a print (KAN-14760): when Auto changes over is not for the check to decide.
    this.stopProofWatch = onStopPressed(() => { this.proofUntil = Date.now() + 11000 })
    this.stopRetryWatch = onTryAgain(this.tryAgain)
    this.stopNetworkWatch = onNetworkBack(() => {
      if (this.moving?.controller.taken) return
      this.resetBackoff()
      // The socket retries itself now: the hold on the route it was on starts again, so nothing re-opens on top of it.
      // Brief opens before that were the network's, not the way's (KAN-14549).
      if (this.lastLive) this.lastLive = { ...this.lastLive, at: Date.now(), brief: undefined }
    })
    webBluetooth()?.addEventListener('availabilitychanged', this.onAvailability)
  }

  beforeDestroy () {
    cancelSetupLook('radio')
    cancelSetupLook('dropped')
    this.cancelRemake?.()
    this.moving?.cancel?.()
    autoRetry.current = null
    autoAwaiting.on = false
    if (this.autoTimer) clearInterval(this.autoTimer)
    this.stopNetworkWatch?.()
    this.stopOpenWatch?.()
    this.stopProofWatch?.()
    this.stopRetryWatch?.()
    webBluetooth()?.removeEventListener('availabilitychanged', this.onAvailability)
  }
}
</script>

<style lang="scss" scoped>
  .ble-fallback {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px;
    margin: 0 0 16px;
    padding: 10px 16px;
    border-radius: 16px;
    color: var(--m3d-text);
    background: color-mix(in srgb, var(--m3d-warning) 16%, var(--m3d-surface));
  }

  .ble-fallback__icon {
    flex: none;
    color: var(--m3d-warning);
  }

  .ble-fallback__text {
    display: flex;
    flex: 1 1 240px;
    flex-wrap: wrap;
    gap: 2px 10px;
    min-width: 0;
    font-size: 14px;

    span {
      color: var(--m3d-text-muted);
    }
  }

  .ble-fallback__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;

    button {
      padding: 6px 14px;
      border-radius: 999px;
      font-size: 14px;
      font-weight: 600;
      color: var(--m3d-text);
      background: var(--m3d-surface);
      border: 1px solid color-mix(in srgb, var(--m3d-text) 20%, transparent);

      &:disabled {
        opacity: 0.5;
      }
    }
  }
</style>
