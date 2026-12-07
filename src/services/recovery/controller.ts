/**
 * Bounded auto-recovery controller for Klipper, MCUs, and Moonraker (KAN-9069).
 *
 * Watches store state, waits a 5 s grace period, runs up to 3 attempts spaced
 * by 0 s / 15 s / 45 s (+ 0..2 s jitter), re-reads `server.info` before each
 * attempt, coordinates across browser tabs with a per-printer lock, respects
 * `commandControlAvailable` and the user's auto-recovery setting, and mirrors
 * active incidents into the notifications store.
 */
import Vue from 'vue'
import type { Store } from 'vuex'
import type { RootState } from '@/store/types'
import type { ServerInfo } from '@/store/server/types'
import type { Confirm } from '@/plugins/confirm'
import { SocketActions } from '@/api/socketActions'
import { machineFaults } from '@/services/machine-faults/faults'
import { commandControlAvailableFor } from '@/mixins/typed-commands'
import { printerIdentity } from '@/services/printer-identity'
import { cloudState } from '@/services/muon-cloud/state'
import { hostPower } from '@/services/system/restart'
import { ACTIVE_PHASES } from '@/services/updates/model'
import { updateWatch } from '@/services/updates/watch'
import { registerNotificationAction } from '@/services/notifications/actions'
import { wasEmergencyStopRecent } from './estop'
import {
  ATTEMPT_TIMEOUT_MS,
  BACK_AUTO_HIDE_MS,
  COUNTER_RESET_READY_MS,
  CYCLE_WINDOW_MS,
  GRACE_PERIOD_MS,
  KLIPPY_DOWN_GRACE_MS,
  MAX_ATTEMPTS,
  MAX_CYCLES_PER_WINDOW,
  MOONRAKER_RECONNECT_LIMIT,
  STARTUP_STUCK_MS,
  actionCopy,
  backoffDelayMs,
  bannerText,
  canRunAction,
  delayWithJitter,
  detectIncident,
  notificationTitle,
  type HoldReason,
  type IncidentKind,
  type RecoveryAction,
  type RecoveryBannerModel,
  type RecoveryIncident,
  type RecoveryPhase
} from './model'

export const RECOVERY_NOTIFICATION_ID = 'klipper-recovery'
export const RECOVERY_ACTION_RUN_KEY = 'recovery-restart'
export const RECOVERY_NOTIFICATION_TID = 'recovery-notification-restart'

const LOCK_PREFIX = 'muon3d.recovery.lock.'
const CYCLES_PREFIX = 'muon3d.recovery.cycles.'
const HOLD_PREFIX = 'muon3d.recovery.hold.'
const CHANNEL_NAME = 'muon3d.recovery'
const LOCK_TTL_MS = 90_000
const LOCK_HEARTBEAT_MS = 15_000
const PEER_POLL_MS = 5_000
const MOONRAKER_POLL_MS = 1_000
const MOONRAKER_FALLBACK_FAIL_MS = 20_000
const MANUAL_RECONNECT_TIMEOUT_MS = 20_000

export interface RecoveryState extends RecoveryBannerModel {
  delegatedToPeer: boolean;
  incidentCount: number;
  printerKey: string;
}

interface RecoveryLock {
  tabId: string;
  printerKey: string;
  phase: RecoveryPhase;
  attempt: number;
  maxAttempts: number;
  incidentKind: IncidentKind | null;
  updatedAt: number;
  expiresAt: number;
}

interface PeerMessage {
  type: 'state' | 'release';
  lock: RecoveryLock;
}

interface PrinterCounter {
  count: number;
  readySince: number | null;
  resetTimer: ReturnType<typeof setTimeout> | null;
}

export interface RecoveryControllerDeps {
  random?: () => number;
  now?: () => number;
  sendServerInfo?: () => Promise<unknown>;
  sendAction?: (action: RecoveryAction) => Promise<unknown>;
  getReconnectCount?: () => number;
}

function makeTabId (): string {
  return `${Math.random().toString(36).slice(2, 10)}-${Date.now().toString(36)}`
}

export const recoveryState = Vue.observable<RecoveryState>({
  phase: 'idle',
  incident: null,
  attempt: 0,
  maxAttempts: MAX_ATTEMPTS,
  manual: false,
  canControl: false,
  autoRestartEnabled: true,
  delegatedToPeer: false,
  incidentCount: 0,
  printerKey: ''
})

export class RecoveryController {
  readonly state: RecoveryState
  private readonly tabId = makeTabId()
  private readonly random: () => number
  private readonly now: () => number
  private readonly sendServerInfo: () => Promise<unknown>
  private readonly sendAction: (action: RecoveryAction) => Promise<unknown>
  private readonly getReconnectCount: () => number

  private store: Store<RootState> | null = null
  private reconnectFn: (() => void) | null = null
  private active = false
  private wasConnected = false
  private startupSince: number | null = null
  private disconnectedSince: number | null = null
  private generation = 0
  private lastNotificationSignature = ''

  private graceTimer: ReturnType<typeof setTimeout> | null = null
  private retryTimer: ReturnType<typeof setTimeout> | null = null
  private attemptTimer: ReturnType<typeof setTimeout> | null = null
  private startupTimer: ReturnType<typeof setTimeout> | null = null
  private backHideTimer: ReturnType<typeof setTimeout> | null = null
  private lockHeartbeatTimer: ReturnType<typeof setInterval> | null = null
  private peerPollTimer: ReturnType<typeof setInterval> | null = null
  private moonrakerPollTimer: ReturnType<typeof setInterval> | null = null

  private channel: BroadcastChannel | null = null
  private readonly counters = new Map<string, PrinterCounter>()
  /** E-stop / thermal holds stay until Klippy reports ready again, whatever the 60 s e-stop window says. */
  /** `updatedAt` of a silent owner's lock we already gave up on, so we do not mirror it again. */
  private silentPeerUpdatedAt: number | null = null
  private readonly stickyHolds = new Map<string, HoldReason>()
  /** Start times of automatic recovery cycles per printer, for the rolling cap. */
  private readonly cycleStarts = new Map<string, number[]>()
  private readonly onStorageBound: (e: StorageEvent) => void
  private readonly onBeforeUnloadBound: () => void

  constructor (state: RecoveryState = recoveryState, deps: RecoveryControllerDeps = {}) {
    this.state = state
    this.random = deps.random ?? Math.random
    this.now = deps.now ?? Date.now
    // A rejected RPC counts as no answer (a failed try), never an unhandled rejection.
    const safe = <A extends unknown[]>(f: (...a: A) => Promise<unknown> | unknown) => async (...a: A): Promise<unknown> => {
      try { return await f(...a) } catch { return undefined }
    }
    this.sendServerInfo = safe(deps.sendServerInfo ?? (() => SocketActions.serverInfo()))
    this.sendAction = safe(deps.sendAction ?? ((action: RecoveryAction) => this.defaultSendAction(action)))
    this.getReconnectCount = deps.getReconnectCount ?? (() => Vue.$socket?.reconnectCount ?? 0)
    this.onStorageBound = (e: StorageEvent) => this.handleStorageEvent(e)
    this.onBeforeUnloadBound = () => this.releaseLock()
  }

  private defaultSendAction (action: RecoveryAction): Promise<unknown> {
    switch (action) {
      case 'firmware_restart':
        return SocketActions.printerFirmwareRestart()
      case 'klipper_restart':
        return SocketActions.printerRestart()
      case 'service_restart':
        return SocketActions.machineServicesRestart('klipper')
      case 'reconnect':
        this.reconnectFn?.()
        return Promise.resolve('ok')
    }
  }

  attach (store: Store<RootState>, callbacks: { reconnect?: () => void; evaluateImmediately?: boolean } = {}): void {
    this.store = store
    this.reconnectFn = callbacks.reconnect ?? null
    this.active = true
    this.installCrossTab()
    registerNotificationAction(RECOVERY_ACTION_RUN_KEY, async confirm => { await this.requestManualRestart(confirm) })
    if (callbacks.evaluateImmediately !== false) {
      this.evaluate()
    }
  }

  detach (): void {
    this.active = false
    this.clearCycleTimers()
    this.clearStartupTimer()
    this.clearBackHideTimer()
    this.clearMoonrakerPollTimer()
    this.releaseLock()
    this.uninstallCrossTab()
    for (const c of this.counters.values()) {
      if (c.resetTimer) clearTimeout(c.resetTimer)
      c.resetTimer = null
    }
    this.store = null
    this.reconnectFn = null
  }

  /** Pauses recovery when leaving printer pages (e.g. account, library, foreign printer). */
  suspend (): void {
    if (!this.active) return
    this.clearCycleTimers()
    this.clearStartupTimer()
    this.clearBackHideTimer()
    this.clearMoonrakerPollTimer()
    this.releaseLock()
    this.state.phase = 'idle'
    this.state.incident = null
    this.state.attempt = 0
    this.state.manual = false
    this.state.delegatedToPeer = false
    this.clearNotification()
  }

  /** Re-evaluates store facts and advances the recovery state machine. */
  evaluate (): void {
    if (!this.active || !this.store) return

    const now = this.now()
    const printerKey = printerIdentity(this.store, cloudState.activePrinterId)
    if (printerKey !== this.state.printerKey) {
      this.onPrinterSwitched(printerKey)
    }

    const serverInfo = (this.store.getters['server/getInfo'] ?? {}) as Partial<ServerInfo>
    const klippyState = String(serverInfo.klippy_state ?? '').trim().toLowerCase()
    const klippyConnected = !!serverInfo.klippy_connected
    const stateMessage = String(this.store.getters['printer/getKlippyStateMessage'] ?? '')
    const socketConnected = !!this.store.getters['socket/getConnectionState']
    const apiConnected = !!this.store.getters['socket/getApiConnected']
    const socketConnecting = !!this.store.getters['socket/getConnectingState']
    const serverInfoLoaded = Boolean(
      klippyState !== '' ||
      (Array.isArray(serverInfo.components) && serverInfo.components.length > 0) ||
      serverInfo.moonraker_version
    )
    const hasMachineFaultReset = machineFaults(this.store.state.printer?.printer).some(f => f.canReset)
    const canControl = commandControlAvailableFor(this.store)
    const autoRecoverSetting = this.store.state.config?.uiSettings?.general?.autoRecoverOnFault
    const autoRestartEnabled = autoRecoverSetting !== false

    this.state.canControl = canControl
    this.state.autoRestartEnabled = autoRestartEnabled

    if (socketConnected && apiConnected) {
      this.wasConnected = true
      this.disconnectedSince = null
      this.clearMoonrakerPollTimer()
    } else if (this.wasConnected && this.disconnectedSince === null) {
      this.disconnectedSince = now
    }

    // Track continuous `startup` duration for the 45 s stuck-startup detector.
    // Also counts the time Klippy is not connected at all (KLIPPY_DOWN_GRACE_MS): an ordinary restart drops it briefly.
    if (socketConnected && apiConnected && serverInfoLoaded && (klippyState === 'startup' || !klippyConnected || klippyState === 'disconnected')) {
      if (this.startupSince === null) {
        this.startupSince = now
        this.scheduleStartupTimer()
      }
    } else {
      this.startupSince = null
      this.clearStartupTimer()
    }

    const startupDurationMs = this.startupSince !== null ? Math.max(0, now - this.startupSince) : 0
    const hostOff = hostPower.offAt !== null
    const updating = this.isUpdating()

    let detected = this.applyStickyHold(detectIncident({
      klippyState,
      klippyConnected,
      stateMessage,
      socketConnected,
      apiConnected,
      socketConnecting,
      wasConnected: this.wasConnected,
      serverInfoLoaded,
      startupDurationMs,
      recentEstop: wasEmergencyStopRecent(now),
      hasMachineFaultReset,
      klipperServiceStopped: this.klipperServiceStopped(),
      updating
    }), printerKey)

    // Do not treat intentional host shutdown or OTA update reboot as an unexpected Moonraker outage.
    if (detected?.kind === 'moonraker_unreachable' && (hostOff || updating)) {
      detected = null
    }

    const isReady = socketConnected && apiConnected && serverInfoLoaded && klippyConnected && klippyState === 'ready'

    if (detected === null) {
      if (isReady) {
        this.onPrinterReady(printerKey, now)
        return
      }
      if (hasMachineFaultReset) {
        this.resetToIdle()
        return
      }
      // If Klippy is temporarily in `startup` (< 45 s) or server.info is refreshing
      // mid-restart, keep the active restarting state intact until ready or timeout.
      if (this.state.phase === 'restarting') {
        return
      }
      // If we were showing a moonraker outage and the socket came back (waiting for first server.info),
      // transition to 'back' cleanly.
      if (this.state.incident?.kind === 'moonraker_unreachable' && socketConnected && apiConnected) {
        this.markRecovered()
      }
      return
    }

    // An incident is present: cancel ready-counter reset and any lingering 'back' hide timer.
    this.cancelReadyResetTimer(printerKey)
    this.clearBackHideTimer()

    if (detected.kind === 'moonraker_unreachable') {
      this.handleMoonrakerUnreachable(detected, now)
      return
    }

    this.handleKlippyIncident(detected, printerKey, now)
  }

  /** An update (OTA/aux watcher or Moonraker's update_manager) restarts services on purpose. */
  private isUpdating (): boolean {
    const watching = !!updateWatch.remembered && ACTIVE_PHASES.includes(updateWatch.remembered.phase)
    return watching || !!this.store?.state.version?.busy
  }

  /** Once held for an e-stop or thermal fault, every later Klippy fault for that printer is held until `ready`. */
  private applyStickyHold (incident: RecoveryIncident | null, printerKey: string = this.state.printerKey): RecoveryIncident | null {
    if (!incident || incident.kind === 'moonraker_unreachable') return incident
    const reason = this.readStickyHold(printerKey)
    if (!reason || incident.holdReason === reason) return incident
    return { ...incident, autoRestart: false, holdReason: reason, fingerprint: `${incident.kind}:${reason}` }
  }

  private onPeerGone (): void {
    this.state.delegatedToPeer = false
    this.clearPeerPoll()
    // Mirroring a peer that left: never start an attempt of our own. Ready is picked up by evaluate; otherwise show the button.
    const mirroring = this.state.phase === 'waiting' || this.state.phase === 'restarting'
    if (mirroring && !this.state.manual && this.state.incident && !this.isReadyNow()) {
      this.state.phase = 'failed'
      this.state.attempt = MAX_ATTEMPTS
      this.syncNotification()
      return
    }
    this.evaluate()
  }

  private isReadyNow (): boolean {
    if (!this.store) return false
    const info = (this.store.getters['server/getInfo'] ?? {}) as Partial<ServerInfo>
    return String(info.klippy_state ?? '').trim().toLowerCase() === 'ready' && !!info.klippy_connected
  }

  private handleMoonrakerUnreachable (detected: RecoveryIncident, now: number): void {
    // If the user explicitly clicked Reconnect and it's in progress, keep showing restarting until timeout.
    if (this.state.phase === 'restarting' && this.state.manual && this.state.incident?.kind === 'moonraker_unreachable') {
      return
    }
    const reconnects = this.getReconnectCount()
    const elapsed = this.disconnectedSince !== null ? now - this.disconnectedSince : 0
    if (reconnects >= MOONRAKER_RECONNECT_LIMIT || elapsed >= MOONRAKER_FALLBACK_FAIL_MS) {
      this.clearMoonrakerPollTimer()
      this.clearCycleTimers()
      this.state.incident = detected
      this.state.phase = 'failed'
      this.state.attempt = MAX_ATTEMPTS
      this.state.manual = false
      this.state.delegatedToPeer = false
      this.syncNotification()
      return
    }

    // Let the socket client's own reconnect handle the bounded initial tries; poll until limit or recovery.
    if (!this.moonrakerPollTimer) {
      this.moonrakerPollTimer = setInterval(() => this.evaluate(), MOONRAKER_POLL_MS)
    }
  }

  private handleKlippyIncident (detected: RecoveryIncident, printerKey: string, now: number): void {
    const canControl = this.state.canControl
    const autoRestartEnabled = this.state.autoRestartEnabled

    // Deliberate stops (e-stop / thermal safety) NEVER auto-restart.
    if (!detected.autoRestart) {
      // A manual restart under way keeps its progress display while Klippy comes back.
      if (this.state.phase === 'restarting' && this.state.manual) {
        this.state.incident = detected
        this.syncNotification()
        return
      }
      this.enterHeld(detected, printerKey)
      return
    }

    // Check whether another tab is currently running recovery for this printer.
    const peerLock = this.readOtherTabLock(printerKey, now)
    const gaveUpOnPeer = this.state.phase === 'failed' && peerLock?.updatedAt === this.silentPeerUpdatedAt
    if (peerLock && !gaveUpOnPeer && (peerLock.phase === 'waiting' || peerLock.phase === 'restarting')) {
      this.clearCycleTimers()
      this.state.incident = detected
      this.state.phase = peerLock.phase
      this.state.attempt = peerLock.attempt
      this.state.manual = false
      this.state.delegatedToPeer = true
      this.ensurePeerPoll()
      this.syncNotification()
      return
    }
    this.state.delegatedToPeer = false
    this.clearPeerPoll()

    // A viewer cannot send commands: show held banner without buttons.
    if (!canControl) {
      this.enterHeld(detected, printerKey)
      return
    }

    // If a manual restart is currently running, keep tracking it (updating message/incident in place).
    if (this.state.phase === 'restarting' && this.state.manual) {
      this.state.incident = detected
      this.syncNotification()
      return
    }

    // Setting off: show button straight away, never send automatically.
    if (!autoRestartEnabled) {
      this.enterHeld(detected, printerKey)
      return
    }

    // Already failed after bounded tries for this incident: stay failed (no infinite loop).
    if (this.state.phase === 'failed' && this.state.incident?.kind !== 'moonraker_unreachable') {
      this.state.incident = detected
      this.syncNotification()
      return
    }

    // Already waiting or restarting automatically: refresh incident details (e.g. once printer.info arrives).
    if (this.state.phase === 'waiting' || this.state.phase === 'restarting') {
      this.state.incident = detected
      this.syncNotification()
      return
    }

    // Fresh automatic recovery cycle.
    if (this.state.phase === 'idle' || this.state.phase === 'back') {
      this.incrementIncidentCount(printerKey)
    }

    // A fault that keeps coming back after every restart must not loop: cap the cycles in a rolling window.
    if (this.readCycleStarts(printerKey, now).length >= MAX_CYCLES_PER_WINDOW) {
      this.clearCycleTimers()
      this.releaseLock()
      this.state.incident = detected
      this.state.phase = 'failed'
      this.state.attempt = 0
      this.state.manual = false
      this.syncNotification()
      return
    }

    this.clearCycleTimers()
    this.state.incident = detected
    this.state.phase = 'waiting'
    this.state.attempt = 0
    this.state.manual = false
    this.syncNotification()

    const gen = ++this.generation
    const waitMs = delayWithJitter(GRACE_PERIOD_MS, this.random)
    this.graceTimer = setTimeout(() => {
      this.graceTimer = null
      if (gen !== this.generation || !this.active) return
      this.executeAttempt(0, gen)
    }, waitMs)
  }

  private enterHeld (detected: RecoveryIncident, printerKey: string): void {
    const wasIdle = this.state.phase === 'idle' || this.state.phase === 'back'
    if (detected.holdReason === 'estop' || detected.holdReason === 'thermal') {
      this.writeStickyHold(printerKey, detected.holdReason)
    }
    this.clearCycleTimers()
    this.releaseLock()
    if (wasIdle) {
      this.incrementIncidentCount(printerKey)
    }
    this.state.incident = detected
    this.state.phase = 'held'
    this.state.attempt = 0
    this.state.manual = false
    this.state.delegatedToPeer = false
    this.syncNotification()
  }

  private async executeAttempt (attemptIndex: number, gen: number): Promise<void> {
    if (!this.active || !this.store || gen !== this.generation) return

    const incident = this.state.incident
    if (!incident || !incident.autoRestart) return
    if (!this.state.canControl || !this.state.autoRestartEnabled) {
      this.enterHeld(incident, this.state.printerKey)
      return
    }

    // Coordinate across browser tabs: only one tab sends attempts per printer.
    if (!this.tryAcquireLock(this.state.printerKey, 'restarting', attemptIndex + 1, incident.kind)) {
      const peer = this.readOtherTabLock(this.state.printerKey, this.now())
      this.state.delegatedToPeer = true
      if (peer) {
        this.state.phase = peer.phase
        this.state.attempt = peer.attempt
      }
      this.ensurePeerPoll()
      this.syncNotification()
      return
    }

    // The tab that wins the lock and starts a cycle records it, so the cap is per printer across tabs and reloads.
    if (attemptIndex === 0) this.recordCycleStart(this.state.printerKey, this.now())

    // Right before each attempt, re-read server.info. If another client already fixed it, stop and report success.
    const freshInfo = await this.sendServerInfo() as Partial<ServerInfo> | undefined
    if (!this.active || gen !== this.generation) return

    if (freshInfo && String(freshInfo.klippy_state ?? '').toLowerCase() === 'ready' && freshInfo.klippy_connected) {
      this.markRecovered()
      return
    }

    // Re-check store state in case printer.info arrived with an e-stop/thermal fault or ready state.
    const refreshedIncident = this.currentIncidentFromStore()
    if (!refreshedIncident || refreshedIncident.kind === 'moonraker_unreachable') {
      const info = (this.store.getters['server/getInfo'] ?? {}) as Partial<ServerInfo>
      if (String(info.klippy_state ?? '').toLowerCase() === 'ready' && info.klippy_connected) {
        this.markRecovered()
      }
      return
    }
    if (!refreshedIncident.autoRestart) {
      this.enterHeld(refreshedIncident, this.state.printerKey)
      return
    }

    this.state.incident = refreshedIncident
    this.state.phase = 'restarting'
    this.state.attempt = attemptIndex + 1
    this.state.manual = false
    this.writeLock(this.state.printerKey, 'restarting', attemptIndex + 1, refreshedIncident.kind)
    this.startLockHeartbeat()
    this.syncNotification()

    const response = await this.sendAction(refreshedIncident.action)
    if (!this.active || gen !== this.generation) return

    if (response === undefined) {
      this.onAttemptFailed(attemptIndex, gen)
      return
    }

    this.clearAttemptTimer()
    this.attemptTimer = setTimeout(() => {
      this.attemptTimer = null
      if (!this.active || gen !== this.generation) return
      this.onAttemptFailed(attemptIndex, gen)
    }, ATTEMPT_TIMEOUT_MS)
  }

  private onAttemptFailed (attemptIndex: number, gen: number): void {
    if (!this.active || gen !== this.generation) return
    this.clearAttemptTimer()

    const nextIndex = attemptIndex + 1
    const nextBackoff = backoffDelayMs(nextIndex)
    if (nextBackoff === null) {
      // Bounded tries exhausted: give up and surface the manual button.
      this.releaseLock()
      this.state.phase = 'failed'
      this.state.attempt = MAX_ATTEMPTS
      this.state.manual = false
      this.syncNotification()
      return
    }

    const delayMs = delayWithJitter(nextBackoff, this.random)
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null
      if (!this.active || gen !== this.generation) return
      this.executeAttempt(nextIndex, gen)
    }, delayMs)
  }

  /** Triggered when the user clicks the banner or bell restart button. */
  async requestManualRestart (confirm: Confirm): Promise<boolean> {
    const incident = this.state.incident
    if (!incident || !this.active) return false
    if (this.state.phase === 'restarting' && this.state.manual) return false
    if (!canRunAction(incident, this.state.canControl)) return false

    const copy = actionCopy(incident.action)
    const ok = await confirm(copy.confirmMessage, {
      title: copy.confirmTitle,
      buttonTrueText: incident.buttonLabel,
      buttonFalseText: 'Cancel',
      danger: incident.action === 'firmware_restart'
    })
    if (!ok || !this.active) return false

    // Re-read current incident in case the printer recovered while the confirm dialog was open.
    if (this.state.phase === 'idle' || this.state.phase === 'back') return false

    this.clearCycleTimers()
    const gen = ++this.generation
    this.state.phase = 'restarting'
    this.state.manual = true
    this.state.attempt = 1
    this.state.delegatedToPeer = false
    this.writeLock(this.state.printerKey, 'restarting', 1, incident.kind)
    this.startLockHeartbeat()
    this.syncNotification()

    if (incident.action === 'reconnect') {
      this.sendAction('reconnect')
      this.attemptTimer = setTimeout(() => {
        this.attemptTimer = null
        if (!this.active || gen !== this.generation) return
        this.releaseLock()
        this.state.phase = 'failed'
        this.state.manual = false
        this.syncNotification()
      }, MANUAL_RECONNECT_TIMEOUT_MS)
      return true
    }

    const response = await this.sendAction(incident.action)
    if (!this.active || gen !== this.generation) return false

    if (response === undefined) {
      this.releaseLock()
      this.state.phase = 'failed'
      this.state.manual = false
      this.syncNotification()
      return false
    }

    this.attemptTimer = setTimeout(() => {
      this.attemptTimer = null
      if (!this.active || gen !== this.generation) return
      this.releaseLock()
      this.state.phase = 'failed'
      this.state.manual = false
      this.syncNotification()
    }, ATTEMPT_TIMEOUT_MS)
    return true
  }

  private currentIncidentFromStore (): RecoveryIncident | null {
    if (!this.store) return null
    const now = this.now()
    const serverInfo = (this.store.getters['server/getInfo'] ?? {}) as Partial<ServerInfo>
    const klippyState = String(serverInfo.klippy_state ?? '').trim().toLowerCase()
    const klippyConnected = !!serverInfo.klippy_connected
    const stateMessage = String(this.store.getters['printer/getKlippyStateMessage'] ?? '')
    const socketConnected = !!this.store.getters['socket/getConnectionState']
    const apiConnected = !!this.store.getters['socket/getApiConnected']
    const socketConnecting = !!this.store.getters['socket/getConnectingState']
    const serverInfoLoaded = Boolean(
      klippyState !== '' ||
      (Array.isArray(serverInfo.components) && serverInfo.components.length > 0) ||
      serverInfo.moonraker_version
    )
    const hasMachineFaultReset = machineFaults(this.store.state.printer?.printer).some(f => f.canReset)
    const startupDurationMs = this.startupSince !== null ? Math.max(0, now - this.startupSince) : 0

    return this.applyStickyHold(detectIncident({
      klippyState,
      klippyConnected,
      stateMessage,
      socketConnected,
      apiConnected,
      socketConnecting,
      wasConnected: this.wasConnected,
      serverInfoLoaded,
      startupDurationMs,
      recentEstop: wasEmergencyStopRecent(now),
      hasMachineFaultReset,
      klipperServiceStopped: this.klipperServiceStopped(),
      updating: this.isUpdating()
    }), this.state.printerKey)
  }

  private onPrinterReady (printerKey: string, now: number): void {
    this.clearStickyHold(printerKey)
    this.scheduleReadyResetTimer(printerKey, now)

    if (this.state.phase === 'waiting' || this.state.phase === 'restarting' || this.state.phase === 'failed' || this.state.phase === 'held') {
      this.markRecovered()
    }
  }

  private markRecovered (): void {
    this.clearCycleTimers()
    this.clearMoonrakerPollTimer()
    this.releaseLock()
    this.clearNotification()
    this.state.phase = 'back'
    this.state.manual = false
    this.state.delegatedToPeer = false

    this.clearBackHideTimer()
    this.backHideTimer = setTimeout(() => {
      this.backHideTimer = null
      if (this.state.phase === 'back') {
        this.state.phase = 'idle'
        this.state.incident = null
        this.state.attempt = 0
      }
    }, BACK_AUTO_HIDE_MS)
  }

  private resetToIdle (): void {
    this.clearCycleTimers()
    this.clearBackHideTimer()
    this.clearMoonrakerPollTimer()
    this.releaseLock()
    this.clearNotification()
    this.state.phase = 'idle'
    this.state.incident = null
    this.state.attempt = 0
    this.state.manual = false
    this.state.delegatedToPeer = false
  }

  private onPrinterSwitched (nextPrinterKey: string): void {
    this.clearCycleTimers()
    this.clearStartupTimer()
    this.clearBackHideTimer()
    this.clearMoonrakerPollTimer()
    this.releaseLock()
    this.clearNotification()
    this.wasConnected = false
    this.startupSince = null
    this.disconnectedSince = null
    this.state.printerKey = nextPrinterKey
    this.state.phase = 'idle'
    this.state.incident = null
    this.state.attempt = 0
    this.state.manual = false
    this.state.delegatedToPeer = false
    this.state.incidentCount = this.counters.get(nextPrinterKey)?.count ?? 0
  }

  // -- Per-printer incident counter (resets after 2 min of `ready`) -----------

  private ensureCounter (printerKey: string): PrinterCounter {
    let entry = this.counters.get(printerKey)
    if (!entry) {
      entry = { count: 0, readySince: null, resetTimer: null }
      this.counters.set(printerKey, entry)
    }
    return entry
  }

  private incrementIncidentCount (printerKey: string): void {
    if (!printerKey) return
    const entry = this.ensureCounter(printerKey)
    if (entry.resetTimer) {
      clearTimeout(entry.resetTimer)
      entry.resetTimer = null
    }
    entry.readySince = null
    entry.count += 1
    if (printerKey === this.state.printerKey) {
      this.state.incidentCount = entry.count
    }
  }

  private scheduleReadyResetTimer (printerKey: string, now: number): void {
    if (!printerKey) return
    const entry = this.counters.get(printerKey)
    if (!entry || entry.count === 0) return
    if (entry.readySince === null) entry.readySince = now
    if (entry.resetTimer) return
    const remaining = Math.max(0, COUNTER_RESET_READY_MS - (now - entry.readySince))
    entry.resetTimer = setTimeout(() => {
      entry.resetTimer = null
      entry.count = 0
      entry.readySince = null
      if (printerKey === this.state.printerKey) {
        this.state.incidentCount = 0
      }
    }, remaining)
  }

  private cancelReadyResetTimer (printerKey: string): void {
    const entry = this.counters.get(printerKey)
    if (!entry) return
    entry.readySince = null
    if (entry.resetTimer) {
      clearTimeout(entry.resetTimer)
      entry.resetTimer = null
    }
  }

  // -- Bell notification sync -------------------------------------------------

  private syncNotification (): void {
    if (!this.store) return
    const { phase, incident } = this.state
    if (!incident || phase === 'idle' || phase === 'back') {
      this.clearNotification()
      return
    }

    const showButton = (phase === 'failed' || phase === 'held') && canRunAction(incident, this.state.canControl)
    const description = bannerText(this.state)
    const title = notificationTitle(this.state)
    const type = phase === 'failed' || phase === 'held' ? 'error' : 'warning'
    const action = showButton
      ? { label: incident.buttonLabel, runKey: RECOVERY_ACTION_RUN_KEY, tid: RECOVERY_NOTIFICATION_TID }
      : undefined

    const signature = JSON.stringify({ type, title, description, action })
    if (signature === this.lastNotificationSignature) return
    this.lastNotificationSignature = signature

    this.store.dispatch('notifications/pushNotification', {
      id: RECOVERY_NOTIFICATION_ID,
      type,
      title,
      description,
      clear: false,
      merge: true,
      action
    })
  }

  private clearNotification (): void {
    if (!this.store) return
    if (!this.lastNotificationSignature) return
    this.lastNotificationSignature = ''
    this.store.dispatch('notifications/clearNotification', RECOVERY_NOTIFICATION_ID)
  }

  // -- Cross-tab lock (localStorage + BroadcastChannel / storage event) -------

  private lockKey (printerKey: string): string {
    return `${LOCK_PREFIX}${printerKey}`
  }

  private readLock (printerKey: string): RecoveryLock | null {
    if (!printerKey) return null
    try {
      const raw = localStorage.getItem(this.lockKey(printerKey))
      if (!raw) return null
      const parsed = JSON.parse(raw) as RecoveryLock
      if (!parsed || typeof parsed.tabId !== 'string' || typeof parsed.expiresAt !== 'number') return null
      return parsed
    } catch {
      return null
    }
  }

  private readOtherTabLock (printerKey: string, now: number): RecoveryLock | null {
    const lock = this.readLock(printerKey)
    if (!lock) return null
    if (lock.tabId === this.tabId) return null
    if (lock.expiresAt <= now) return null
    return lock
  }

  /**
   * A lock the owner has not refreshed for a whole attempt timeout. Only a tab that is already mirroring uses this,
   * to give up on a stuck owner; taking a lock still waits for the 90 s expiry (hidden tabs heartbeat about once a minute).
   */
  private isPeerSilent (lock: RecoveryLock, now: number): boolean {
    return now - lock.updatedAt > ATTEMPT_TIMEOUT_MS
  }

  // -- Per-printer persisted state (cycle starts, sticky holds) --------------

  private readCycleStarts (printerKey: string, now: number): number[] {
    let list: unknown = this.cycleStarts.get(printerKey) ?? []
    try {
      const raw = localStorage.getItem(`${CYCLES_PREFIX}${printerKey}`)
      if (raw) list = JSON.parse(raw)
    } catch { /* malformed or unavailable: use what we have */ }
    if (!Array.isArray(list)) return []
    return list.filter((t): t is number => typeof t === 'number' && Number.isFinite(t) && now - t < CYCLE_WINDOW_MS && t <= now + CYCLE_WINDOW_MS)
  }

  private recordCycleStart (printerKey: string, now: number): void {
    if (!printerKey) return
    const starts = [...this.readCycleStarts(printerKey, now), now]
    this.cycleStarts.set(printerKey, starts)
    try {
      localStorage.setItem(`${CYCLES_PREFIX}${printerKey}`, JSON.stringify(starts))
    } catch { /* private window or quota */ }
  }

  private readStickyHold (printerKey: string): HoldReason | null {
    let reason: unknown = this.stickyHolds.get(printerKey)
    try {
      const raw = localStorage.getItem(`${HOLD_PREFIX}${printerKey}`)
      if (raw) reason = raw
    } catch { /* unavailable */ }
    return reason === 'estop' || reason === 'thermal' ? reason : null
  }

  private writeStickyHold (printerKey: string, reason: HoldReason): void {
    if (!printerKey) return
    this.stickyHolds.set(printerKey, reason)
    try { localStorage.setItem(`${HOLD_PREFIX}${printerKey}`, reason) } catch { /* ignore */ }
  }

  private clearStickyHold (printerKey: string): void {
    this.stickyHolds.delete(printerKey)
    try { localStorage.removeItem(`${HOLD_PREFIX}${printerKey}`) } catch { /* ignore */ }
  }

  private tryAcquireLock (printerKey: string, phase: RecoveryPhase, attempt: number, incidentKind: IncidentKind | null): boolean {
    const now = this.now()
    if (this.readOtherTabLock(printerKey, now)) return false
    this.writeLock(printerKey, phase, attempt, incidentKind)
    return true
  }

  private writeLock (printerKey: string, phase: RecoveryPhase, attempt: number, incidentKind: IncidentKind | null): void {
    if (!printerKey) return
    const now = this.now()
    const lock: RecoveryLock = {
      tabId: this.tabId,
      printerKey,
      phase,
      attempt,
      maxAttempts: MAX_ATTEMPTS,
      incidentKind,
      updatedAt: now,
      expiresAt: now + LOCK_TTL_MS
    }
    try {
      localStorage.setItem(this.lockKey(printerKey), JSON.stringify(lock))
    } catch { /* private window or quota */ }
    this.postPeerMessage({ type: 'state', lock })
  }

  private releaseLock (): void {
    this.stopLockHeartbeat()
    const printerKey = this.state.printerKey
    if (!printerKey) return
    const existing = this.readLock(printerKey)
    if (!existing || existing.tabId !== this.tabId) return
    try {
      localStorage.removeItem(this.lockKey(printerKey))
    } catch { /* ignore */ }
    this.postPeerMessage({ type: 'release', lock: existing })
  }

  private postPeerMessage (msg: PeerMessage): void {
    try {
      this.channel?.postMessage(msg)
    } catch { /* channel closed or unsupported */ }
  }

  private installCrossTab (): void {
    if (typeof window === 'undefined') return
    window.addEventListener('storage', this.onStorageBound)
    window.addEventListener('beforeunload', this.onBeforeUnloadBound)
    if (typeof BroadcastChannel !== 'undefined' && !this.channel) {
      try {
        this.channel = new BroadcastChannel(CHANNEL_NAME)
        this.channel.onmessage = (event: MessageEvent<PeerMessage>) => this.handlePeerMessage(event.data)
      } catch {
        this.channel = null
      }
    }
  }

  private uninstallCrossTab (): void {
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', this.onStorageBound)
      window.removeEventListener('beforeunload', this.onBeforeUnloadBound)
    }
    if (this.channel) {
      try { this.channel.close() } catch { /* ignore */ }
      this.channel = null
    }
  }

  private handleStorageEvent (event: StorageEvent): void {
    if (!this.active || !this.state.printerKey) return
    if (event.key !== this.lockKey(this.state.printerKey)) return
    if (!event.newValue) {
      if (this.state.delegatedToPeer) this.onPeerGone()
      return
    }
    try {
      const lock = JSON.parse(event.newValue) as RecoveryLock
      this.handlePeerMessage({ type: 'state', lock })
    } catch { /* ignore malformed storage */ }
  }

  private handlePeerMessage (msg: PeerMessage | null | undefined): void {
    if (!this.active || !msg?.lock) return
    const { lock } = msg
    if (lock.tabId === this.tabId || lock.printerKey !== this.state.printerKey) return
    if (msg.type === 'release') {
      if (this.state.delegatedToPeer) this.onPeerGone()
      return
    }
    if (lock.expiresAt > this.now() && (lock.phase === 'waiting' || lock.phase === 'restarting')) {
      this.clearCycleTimers()
      this.state.delegatedToPeer = true
      this.state.phase = lock.phase
      this.state.attempt = lock.attempt
      this.ensurePeerPoll()
      this.syncNotification()
    }
  }

  // -- Timer helpers ----------------------------------------------------------

  private clearCycleTimers (): void {
    ++this.generation
    if (this.graceTimer) clearTimeout(this.graceTimer)
    if (this.retryTimer) clearTimeout(this.retryTimer)
    this.graceTimer = null
    this.retryTimer = null
    this.clearAttemptTimer()
    this.stopLockHeartbeat()
    this.clearPeerPoll()
  }

  private clearAttemptTimer (): void {
    if (this.attemptTimer) clearTimeout(this.attemptTimer)
    this.attemptTimer = null
  }

  /** systemd says the Klipper service is inactive: someone stopped it (a crash reads failed or activating). */
  private klipperServiceStopped (): boolean {
    const svc = this.store?.state.server?.system_info?.service_state?.klipper
    return svc?.active_state === 'inactive'
  }

  private scheduleStartupTimer (): void {
    this.clearStartupTimer()
    // Look again when a dropped Klippy has been gone long enough, then when a startup has been stuck long enough.
    this.startupTimer = setTimeout(() => {
      this.startupTimer = setTimeout(() => {
        this.startupTimer = null
        this.evaluate()
      }, STARTUP_STUCK_MS - KLIPPY_DOWN_GRACE_MS)
      this.evaluate()
    }, KLIPPY_DOWN_GRACE_MS)
  }

  private clearStartupTimer (): void {
    if (this.startupTimer) clearTimeout(this.startupTimer)
    this.startupTimer = null
  }

  private clearBackHideTimer (): void {
    if (this.backHideTimer) clearTimeout(this.backHideTimer)
    this.backHideTimer = null
  }

  private startLockHeartbeat (): void {
    this.stopLockHeartbeat()
    this.lockHeartbeatTimer = setInterval(() => {
      if (!this.active || this.state.phase !== 'restarting' || this.state.delegatedToPeer) {
        this.stopLockHeartbeat()
        return
      }
      this.writeLock(this.state.printerKey, this.state.phase, this.state.attempt, this.state.incident?.kind ?? null)
    }, LOCK_HEARTBEAT_MS)
  }

  private stopLockHeartbeat (): void {
    if (this.lockHeartbeatTimer) clearInterval(this.lockHeartbeatTimer)
    this.lockHeartbeatTimer = null
  }

  private ensurePeerPoll (): void {
    if (this.peerPollTimer) return
    this.peerPollTimer = setInterval(() => {
      if (!this.active || !this.state.delegatedToPeer) {
        this.clearPeerPoll()
        return
      }
      const now = this.now()
      const lock = this.readOtherTabLock(this.state.printerKey, now)
      if (!lock) {
        this.onPeerGone()
      } else if (this.isPeerSilent(lock, now)) {
        this.silentPeerUpdatedAt = lock.updatedAt
        this.onPeerGone()
      }
    }, PEER_POLL_MS)
  }

  private clearPeerPoll (): void {
    if (this.peerPollTimer) clearInterval(this.peerPollTimer)
    this.peerPollTimer = null
  }

  private clearMoonrakerPollTimer (): void {
    if (this.moonrakerPollTimer) clearInterval(this.moonrakerPollTimer)
    this.moonrakerPollTimer = null
  }
}

export const recoveryController = new RecoveryController()
