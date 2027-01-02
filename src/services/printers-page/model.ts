import i18n from '@/plugins/i18n'
import { isNewPrinter } from '@/services/muon-setup/waiting'
import { currentReading, CURRENT_MS, type ReadingState } from '@/util/last-reading'
import { datedStatus } from '@/services/muon-cloud/dated-status'
import { plateState } from '@/services/plate/reading'
import { foreignTemperature } from '@/services/foreign-printers/temperatures'
import { HeaterHistory, heaterText, heaterWord, noPlate, type HeaterTile, type Translator } from '@/services/heater'
import type { Directory, DirectoryEntry } from '@/services/muon-cloud/directory'
import { keyOf } from '@/services/muon-cloud/new-key'
import type { PrinterStatus } from '@/services/muon-cloud/state'
import { localIsNewer } from '@/services/muon-cloud/status'
import { printerNameParts } from '@/util/printer-name'
import { entryRouteLabel } from '@/services/hotspot/model'
import { remoteRouteIcon, remoteRouteLabel } from '@/services/muon-ble/link'
import { byAddressLabel } from '@/services/muon-cloud/direct-address-state'
import type { ForeignStatus } from '@/services/foreign-printers/types'
import { listingText, readFailed } from '@/services/muon-cloud/listing'
import { triesOf } from '@/services/muon-cloud/secure-tries'
import { hasLiveLocalEvidence, offlineForBrowser } from '@/services/muon-cloud/local-presence'

/** What a printer is doing, in the words the page uses. */
export type TileState = 'printing' | 'paused' | 'ready' | 'error' | 'locked' | 'connecting' | 'reconnecting' | 'unreachable' | 'unconfirmed' | 'offline' | 'nearby' | 'here' | 'new'

/** The colour a state is shown in: teal running, green ready, amber needs you, red fault, grey off, blue new. */
export type TileTone = 'run' | 'ok' | 'warn' | 'err' | 'off' | 'info'

/** A print, as far as this browser can see it. */
export interface TileJob {
  file: string | null;
  /** 0 to 100. */
  progress: number | null;
  secondsLeft: number | null;
  layer: number | null;
  layers: number | null;
  nozzle: number | null;
  bed: number | null;
  /** What the heaters are asked to reach (0 or null: off, or not said). */
  nozzleTarget?: number | null;
  bedTarget?: number | null;
  /** What the printer says is loaded, when anyone has said. */
  material?: { name: string | null, colour: string | null } | null;
}

/** Current heater readings for a printer, even while idle. */
export interface TileTemps {
  readings?: { nozzle: HeaterTile, bed: HeaterTile };
  nozzle: number | null;
  bed: number | null;
  nozzleTarget?: number | null;
  bedTarget?: number | null;
}

export interface PrinterTile {
  /** A dated observation, excluded from current status and finish estimates. */
  stale?: boolean;
  startBlocked?: boolean;
  resumeBlocked?: boolean;
  lastState?: ReadingState;
  observedAt?: number;
  /** Keep print actions in place when a failed read changes the connection label. */
  lastPrint?: 'printing' | 'paused';
  lastContactAt?: number;
  key: string;
  entry: DirectoryEntry;
  name: string;
  suffix: string | null;
  state: TileState;
  tone: TileTone;
  /** The pill: Ready, 42%, Paused, Offline. */
  label: string;
  /** The line under the name. */
  detail: string;
  /** Through Muon3D, rather than on this network. */
  remote: boolean;
  job: TileJob | null;
  /** Current nozzle/plate temperatures when known (even while idle). */
  temps?: TileTemps | null;
  heaterLines?: string[];
  /** Optional physical location / bench name when provided by the source. */
  location?: string | null;
  /** The group it is in, for the printing cards. */
  groupName: string | null;
  /** "Connecting" ran out with nothing answering: shown "Not reachable" (KAN-9445). */
  stalled?: boolean;
  /** Who shared it with you, on a printer shared with you (never an address). */
  sharedBy?: string | null;
  /** Held in its place (places.ts), where it would be another kind of card by now: this decides where and how it is drawn. */
  as?: PrinterTile;
}

export interface TileGroup {
  id: string;
  name: string;
  tiles: PrinterTile[];
  /** "1 printing · 2 ready", "All ready", "1 needs you". */
  summary: string;
  summaryTone: TileTone;
  /** One of your account's groups, which can be renamed, removed and dropped into. */
  editable: boolean;
}

export interface PrintersPage {
  printingNow: PrinterTile[];
  groups: TileGroup[];
  found: PrinterTile[];
  offline: PrinterTile[];
  other: PrinterTile[];
  /** Found nearby while a menu was open: drawn after all others, until the page takes its new order (places.ts). */
  late?: PrinterTile[];
  counts: { printers: number, printing: number, ready: number, needsYou: number, offline: number, found: number };
  /** Nothing saved, linked or found: the page welcomes. */
  welcome: boolean;
}

export interface PageSources {
  heaterHistory?: Map<string, HeaterHistory>;
  words?: Translator;
  directory: Directory;
  /** The account's groups, by cloud printer id (U6). */
  groups: Array<{ id: string, name: string, printers: string[] }>;
  /** Live state of the account's printers, read over Iroh. */
  status: Record<string, PrinterStatus>;
  /** The print on the printer Fluidd is on now, from its own socket. */
  activeJob: TileJob | null;
  activePaused?: boolean;
  /** Heater temperatures of the printer Fluidd is on now, even while idle. */
  activeTemps?: TileTemps | null;
  signedIn: boolean;
  foreign?: DirectoryEntry[];
  /** Keeps a ready tile's route line steady through a route handoff (KAN-4994). Optional: without it each call stands alone. */
  routeHold?: RouteLabelHold;
  /** Bounds "Connecting" (KAN-9445). Optional: without it a tile may read Connecting for ever. */
  connecting?: ConnectingWatch;
  /** Saved printers whose last status read failed on the https page, by host (KAN-9445): they read Not reachable. */
  unread?: Record<string, number>;
  lastContact?: Record<string, number>;
  /**
   * The browser's own word for having a network (`navigator.onLine`). False: an account printer with nothing local or
   * over Bluetooth answering for it is Offline, so the card and the counts agree (KAN-12454). Omitted: online.
   */
  online?: boolean;
  /** The time, ms, for the hold; defaults to now. */
  now?: number;
}

/** How long a tile may read "Connecting" with no status row, no LAN record and no socket, ms. */
export const CONNECTING_LIMIT_MS = 20000

/**
 * When each printer was first seen "Connecting" with nothing answering, so the state is bounded without a timer
 * per tile (KAN-9445): past CONNECTING_LIMIT_MS the tile reads "Not reachable". A status row, a LAN record or a
 * socket clears the mark and the tile is normal at once.
 */
export class ConnectingWatch {
  private since = new Map<string, number>()
  private relayDue: number | null = null

  /** Reuse the page's one timer when a reading will expire between presence ticks. */
  watchRelay (due: number) {
    this.relayDue = Math.min(this.relayDue ?? due, due)
  }

  beginPage () {
    this.relayDue = null
  }

  /** The keys read since the last sweep. */
  private touched = new Set<string>()

  /** True when `key` has been waiting on nothing for the limit. `waiting` false forgets it. */
  expired (key: string, waiting: boolean, now: number): boolean {
    this.touched.add(key)
    if (!waiting) {
      this.since.delete(key)
      return false
    }
    const at = this.since.get(key)
    if (at === undefined) {
      this.since.set(key, now)
      return false
    }
    return now - at >= CONNECTING_LIMIT_MS
  }

  /**
   * Ends a compute: forgets every key not read in it, so a tile that left the page (sign-out, another account, a
   * group change) and comes back starts a fresh limit instead of showing "Not reachable" at once.
   */
  sweep (): void {
    for (const key of [...this.since.keys()]) if (!this.touched.has(key)) this.since.delete(key)
    this.touched.clear()
  }

  /** Forgets everything, as when the signed-in account changes. */
  reset (): void {
    this.relayDue = null
    this.since.clear()
    this.touched.clear()
  }

  /** Ms until the next waiting tile runs out, or null when none is waiting. */
  nextDue (now: number): number | null {
    let next = this.relayDue === null ? null : Math.max(0, this.relayDue - now)
    for (const at of this.since.values()) {
      const left = at + CONNECTING_LIMIT_MS - now
      if (left > 0 && (next === null || left < next)) next = left
    }
    return next
  }
}

/** How long a route line is held while its replacement is not yet carrying, ms. */
export const ROUTE_HOLD_MS = 3000

/**
 * The route line of each ready tile, remembered while a route is carrying, so that a handoff
 * (Bluetooth to the LAN, say) does not flash a line for a route that is not open: for a moment the
 * old route has gone, the new one has no address yet, and the entry's cloud record alone would read
 * "Remote, through Muon3D" though no relay session opens (KAN-4994). The previous line is held until
 * the new route carries, or ROUTE_HOLD_MS passes with nothing carrying.
 */
export class RouteLabelHold {
  private seen = new Map<string, { label: string, at: number }>()

  /** The line to show: `label` when `carrying`, else the held one while it is fresh. */
  line (key: string, label: string, carrying: boolean, now: number): string {
    if (carrying) {
      this.seen.set(key, { label, at: now })
      return label
    }
    const was = this.seen.get(key)
    if (was && now - was.at < ROUTE_HOLD_MS) return was.label
    this.seen.delete(key)
    return label
  }
}

function stateOf (e: DirectoryEntry, status: Record<string, PrinterStatus>, watch?: ConnectingWatch, now = Date.now(), unread?: Record<string, number>, online = true): { state: TileState, stalled: boolean } {
  const state = baseState(e, status)
  if (e.foreign || state === 'unconfirmed') return { state, stalled: false }
  // No network here: what the service last said (on this network, ready, printing) cannot be checked, so it is not shown.
  if (offlineForBrowser(e, online, now)) return { state: 'offline', stalled: false }
  // On this network, but its own status read failed: not reachable from this browser, not still reading.
  if (state === 'here' && !e.active && readFailed(e, unread)) return { state: 'unreachable', stalled: true }
  if (!watch || (state === 'here' && e.section === 'found' && e.beside)) return { state, stalled: false }
  // Waiting on nothing: no answering status row (none, or one that says unreachable), no LAN record, no socket.
  // "On this network" with nothing read waits the same way, so an unread printer cannot sit there for ever. One that
  // the browser keeps this page from asking is not waiting on anything but the person's click (KAN-12442).
  const waiting = (state === 'connecting' || state === 'here') && !e.unasked && !e.lan && !e.active && !(e.cloud && status[e.cloud.id]?.reachable)
  return watch.expired(e.key, waiting, now) ? { state: 'unreachable', stalled: true } : { state, stalled: false }
}

function baseState (e: DirectoryEntry, status: Record<string, PrinterStatus>): TileState {
  if (e.foreign) {
    const state = e.foreign.status?.state ?? 'connecting'
    return state === 'idle' ? 'ready' : state === 'offline' ? 'offline' : state
  }
  if (e.health === 'unconfirmed') return 'unconfirmed'
  if (e.elsewhere) return 'unreachable'
  const atWork = e.health === 'printing' || e.health === 'paused' || e.health === 'error'
  if (e.section === 'found' && e.row?.action === 'set-up' && !atWork) return e.row.checkFirst ? 'nearby' : 'new'
  // It said just now that it is new. A print, a pause or a fault is said before that.
  if (!atWork && (e.saved ?? []).some(s => isNewPrinter(s.apiUrl, s.endpointId))) return 'new'
  // Online at the service, but this browser could not reach it: the way in
  // failed, not the printer, so it is not one that needs you.
  // Only when its health came from that way in: a printer Fluidd is on
  // locally has its own socket's health, and a fault there is a fault.
  const s = e.cloud && e.active !== 'local' ? status[e.cloud.id] : undefined
  if (e.health === 'error' && s && !s.reachable) return 'unreachable'
  switch (e.health) {
    case 'printing': return 'printing'
    case 'paused': return 'paused'
    case 'online': return 'ready'
    case 'error': return 'error'
    case 'locked': return 'locked'
    case 'offline': return 'offline'
    case 'nearby': return 'nearby'
    case 'reconnecting': return 'reconnecting'
    // A matching identity alone says nothing about a job or readiness.
    case 'available':
      if (e.section === 'found') return e.beside ? 'here' : 'ready'
      return e.detail.startsWith('On this network') ? 'here' : 'connecting'
    default: return 'connecting'
  }
}

const TONES: Record<TileState, TileTone> = {
  printing: 'run',
  paused: 'warn',
  ready: 'ok',
  error: 'err',
  locked: 'warn',
  connecting: 'off',
  reconnecting: 'warn',
  unreachable: 'off',
  unconfirmed: 'off',
  offline: 'off',
  nearby: 'info',
  here: 'off',
  new: 'info'
}

/** Paused and faulted printers want someone. */
export function needsYou (state: TileState): boolean {
  return state === 'paused' || state === 'error'
}

/** A print from a printer's status read: through Muon3D, or on this network (status.ts). */
function statusJob (s: PrinterStatus | undefined): TileJob | null {
  if (!s || (!s.reachable && s.error !== 'reconnecting' && !s.lastContactAt)) return null
  if (!s.filename && s.state !== 'printing' && s.state !== 'paused') return null
  const progress = typeof s.progress === 'number' ? Math.floor(s.progress * 100) : null
  const elapsed = s.printDuration ?? 0
  const secondsLeft = s.progress && s.progress > 0 && elapsed > 0
    ? Math.max(0, elapsed / s.progress - elapsed)
    : null
  return {
    file: s.filename ?? null,
    progress,
    secondsLeft,
    layer: s.layer ?? null,
    layers: s.totalLayers ?? null,
    nozzle: Number.isFinite(s.extruder?.temperature) ? Math.round(s.extruder!.temperature) : null,
    bed: Number.isFinite(s.bed?.temperature) ? Math.round(s.bed!.temperature) : null,
    nozzleTarget: s.extruder ? s.extruder.target : null,
    bedTarget: s.bed ? s.bed.target : null,
    material: s.material ?? null
  }
}

/**
 * The status read that says most about an entry that Fluidd is not on: the
 * service's, while it reaches the printer; else the one this network gave.
 */
export function statusFor (e: DirectoryEntry, status: Record<string, PrinterStatus>, now: number): PrinterStatus | undefined {
  if (e.health === 'unconfirmed' || (e.section === 'found' && e.beside?.access === 'locked')) return undefined
  const cloud = e.cloud ? status[e.cloud.id] : e.beside && status[e.beside.printerId]
  const lan = e.lan?.health?.status
  return cloud?.reachable && !localIsNewer(cloud, lan, now) ? cloud : lan ?? cloud
}

// A polled status can outlive a connection. Match the LAN discovery freshness window.
const HEATER_FRESH_MS = 60_000

function statusTemps (s?: PrinterStatus): TileTemps | null {
  if (!s?.extruder && !s?.bed) return null
  return {
    nozzle: s.extruder?.temperature ?? null,
    bed: s.bed?.temperature ?? null,
    nozzleTarget: s.extruder?.target ?? null,
    bedTarget: s.bed?.target ?? null
  }
}

function heaterLines (src: PageSources, e: DirectoryEntry, state: TileState, temps: TileTemps | null, status: PrinterStatus | undefined, now: number, dated: boolean): string[] {
  if (!temps || state === 'locked') return []
  const words = src.words ?? {}
  if (e.foreign) {
    const { record, status } = e.foreign
    return status ? status.temps.map(t => `${heaterWord(words, t.id)} ${foreignTemperature(words, record, status, t, now)}`) : []
  }
  const polled = !e.active
  const stale = dated || ['offline', 'unreachable', 'reconnecting', 'connecting'].includes(state) ||
    (polled && (!status?.reachable || status.state?.startsWith('klipper ') || !Number.isFinite(status.updatedAt) || now - status.updatedAt >= HEATER_FRESH_MS))
  let history = src.heaterHistory?.get(e.key)
  if (!history) {
    history = new HeaterHistory()
    src.heaterHistory?.set(e.key, history)
  }
  return (['nozzle', 'bed'] as const).map(id => {
    if (polled && !stale && id === 'bed') {
      const m1 = /\bM1\b/i.test(e.cloud?.model ?? e.beside?.model ?? '')
      const plate = status?.plate
      if (plate === 'off' || ((!plate || plate === 'unsensed') && plateState({}, m1, temps.bed) === 'off')) {
        return `${heaterWord(words, id)} ${heaterText(words, noPlate()).text}`
      }
    }
    const target = id === 'nozzle' ? temps.nozzleTarget : temps.bedTarget
    const r = !stale && temps.readings ? temps.readings[id] : history.read(id, { temperature: temps[id], target }, state === 'printing', stale)
    return `${heaterWord(words, id)} ${heaterText(words, r, 0).text}`
  })
}

/** A file's name without its folders and extension: bracket_v2, not prints/bracket_v2.gcode. */
export function jobName (file: string | null): string | null {
  if (!file) return null
  const base = file.split('/').pop() ?? file
  return base.replace(/\.(gcode|g|gco|bgcode)$/i, '')
}

export function canStart (tile: PrinterTile): boolean {
  return tile.state === 'ready' && !tile.stale && !tile.startBlocked
}

// The alternate card's shortcut only opens files. Print eligibility remains stricter.
export function quickStart (tile: PrinterTile): boolean {
  return !tile.stale && !tile.lastPrint && ['ready', 'error', 'locked', 'new', 'nearby'].includes(tile.state)
}

export function canResume (tile: PrinterTile, opening = false, live?: { socketConnected: boolean, printerPaused: boolean }): boolean {
  if (tile.entry.active && live && (!live.socketConnected || !live.printerPaused)) return false
  return !opening && !tile.resumeBlocked && !tile.lastPrint && !tile.stale && tile.state === 'paused' &&
    (tile.observedAt === undefined || currentReading(tile.observedAt))
}

function tileFor (e: DirectoryEntry, src: PageSources, groupName: string | null): PrinterTile {
  const now = src.now ?? Date.now()
  // KAN-14835: a retained selection does not renew an old relay read.
  // Keep a real local session or live Bluetooth job independent of that read.
  const last = e.cloud && src.status[e.cloud.id]
  const { state, stalled } = stateOf(e, src.status, src.connecting, now, src.unread, src.online)
  const lan = e.lan?.health?.status
  const local = localIsNewer(last || undefined, lan, now)
  const relay = last?.via === 'relay' && last.reachable && !local && e.active !== 'local' && !e.route
  const lost = state === 'offline' || state === 'reconnecting' || state === 'unreachable'
  const dated = e.active !== 'local' && !e.route && !local
    ? datedStatus(last, now, lost)
    : undefined
  // A local reading that took the relay's place keeps its own age: Resume goes by it.
  const observedAt = relay ? last.updatedAt : local && last && last.reachable ? lan?.updatedAt : dated?.at
  const stale = !!dated || (relay && !currentReading(observedAt, now))
  if (relay && !stale) src.connecting?.watchRelay(last.updatedAt + CURRENT_MS)
  const lastPrint = (dated?.state === 'printing' || dated?.state === 'paused') ? dated.state : undefined
  const foreign = e.foreign?.status as ForeignStatus | null | undefined
  const status = statusFor(e, src.status, now)
  const startBlocked = state === 'ready' && e.active !== 'local' && !foreign &&
    (!status?.reachable || !['idle', 'standby', 'complete', 'cancelled', 'ready'].includes(status.state ?? '') || !!(e.active && src.activeJob))
  const nozzle = foreign?.temps.find(t => t.id === 'nozzle')
  const bed = foreign?.temps.find(t => t.id === 'bed')
  const foreignTemps = { nozzle: nozzle?.actual ?? null, nozzleTarget: nozzle?.target ?? null, bed: bed?.actual ?? null, bedTarget: bed?.target ?? null }
  let job = foreign
    ? {
        file: foreign.file,
        progress: foreign.progress === null ? null : Math.floor(foreign.progress * 100),
        secondsLeft: foreign.timeLeft,
        layer: null,
        layers: null,
        ...foreignTemps
      }
    : stale ? statusJob(last) : e.active ? src.activeJob : statusJob(status)
  if (stale && job) job = { ...job, secondsLeft: null }
  const temps = foreign ? (foreign.temps.length ? foreignTemps : null) : e.active ? src.activeTemps ?? (stale ? statusTemps(status) : null) ?? job : statusTemps(status)
  const parts = printerNameParts(e.name)
  const viaBluetooth = e.route === 'bluetooth'
  // A held Bluetooth route that is not carrying (not connected, or up and waiting) is still Bluetooth, never Muon3D (KAN-7832).
  const heldId = e.active === 'cloud' ? (e.cloud?.id ?? e.endpointId) : null
  const heldBluetooth = !viaBluetooth && !!heldId && remoteRouteIcon(heldId) === 'bluetooth'
  const remote = !viaBluetooth && !heldBluetooth && state !== 'nearby' && (e.active === 'cloud' || (e.active !== 'local' && !e.host && !!e.cloud))
  let label: string
  switch (state) {
    case 'printing': label = job?.progress != null ? `${job.progress}%` : 'Printing'; break
    case 'paused': label = 'Paused'; break
    case 'unconfirmed': label = e.detail; break
    case 'ready': label = 'Ready'; break
    case 'error': label = 'Error'; break
    case 'locked': label = 'Wants access'; break
    case 'offline': label = 'Offline'; break
    case 'nearby': label = 'Nearby'; break
    case 'here': label = 'On this network'; break
    case 'reconnecting': label = 'Reconnecting…'; break
    case 'unreachable': label = stalled ? 'Not reachable' : 'Unreachable'; break
    case 'new': label = 'New'; break
    default: label = 'Connecting'
  }
  // Safari and Firefox reach nothing unencrypted from this page: opening helps only a printer with a secure address (KAN-13772).
  const opensHere = e.unasked !== 'unknown' || !!e.beside?.secureName || !!e.beside?.wt || (e.saved ?? []).some(s => /^https:/i.test(s.apiUrl))
  let detail: string
  const waits = state === 'new' && e.section !== 'found'
  if (stale) {
    const reading = dated?.label ?? listingText('unchecked')
    label = lost ? `${state === 'unreachable' ? 'Not reachable' : label} · ${reading}` : reading
    detail = jobName(job?.file ?? null) ?? ''
  } else if (state === 'unconfirmed') {
    // The state says that the browser's question is still open. What to do about it stays said beside it (KAN-12442).
    detail = e.unasked && e.unasked !== 'denied' ? opensHere ? 'Open it to connect' : '' : e.detail
  } else if ((state === 'printing' || state === 'paused') && job?.file) {
    detail = jobName(job.file) ?? e.detail
  } else if (state === 'ready') {
    const relayUp = !!(e.cloud && src.status[e.cloud.id]?.reachable)
    const tried = e.cloud && triesOf(e.cloud.id)
    const internet = relayUp && status?.via === 'relay' && (tried?.name === 'late' || tried?.name === 'unreachable') &&
      !hasLiveLocalEvidence(e, now)
    const line = internet ? listingText('internet') : viaBluetooth ? 'Via Bluetooth' : heldBluetooth ? remoteRouteLabel(heldId) : remote ? (relayUp ? 'Remote, over the cloud' : 'Not connected') : (e.active === 'local' && [e.host, ...(e.saved ?? []).map(s => s.apiUrl)].map(byAddressLabel).find(Boolean)) || entryRouteLabel(e.active, e.host)
    // A route is carrying when Bluetooth is bound, the LAN has an address, or the relay or a local socket is the one Fluidd is on.
    const carrying = viaBluetooth || !!e.host || e.active !== null
    detail = src.routeHold ? src.routeHold.line(e.key, line, carrying, src.now ?? Date.now()) : line
  } else if (state === 'here') {
    detail = e.section === 'found' ? '' : e.unasked === 'denied' ? 'Your browser blocks local network access' : e.unasked ? opensHere ? 'Open it to connect' : listingText('unsupported') : 'Reading its status'
  } else if (e.elsewhere) {
    detail = e.detail
  } else if (stalled) {
    detail = 'No answer yet. Try again in a moment.'
  } else if (state === 'unreachable') {
    detail = listingText('silent')
  } else {
    detail = waits ? i18n.t('app.muon.setup.not_set_up.card').toString() : e.detail
  }
  const sharedBy = e.cloud?.shared ? e.cloud.sharer?.display_name ?? e.cloud.shared_by ?? 'someone' : null
  return {
    lastContactAt: Math.max(
      (e.cloud && src.status[e.cloud.id]?.lastContactAt) || 0,
      status?.reachable ? status.updatedAt : 0,
      e.lan?.health?.checkedAt ?? 0,
      src.lastContact?.[e.endpointId || e.saved?.[0]?.apiUrl || ''] || 0
    ) || undefined,
    sharedBy,
    key: e.key,
    entry: e,
    name: parts.name,
    suffix: parts.suffix,
    state,
    stale,
    startBlocked,
    resumeBlocked: !!e.active && src.activePaused === false,
    observedAt,
    lastState: dated?.state,
    lastPrint,
    tone: stale ? 'off' : TONES[state],
    label,
    detail,
    remote,
    job,
    temps,
    heaterLines: heaterLines(src, e, state, temps, status, now, stale),
    groupName,
    stalled
  }
}

/** "1 printing · 2 ready", or "All ready", or "1 needs you" first when any do. */
export function groupSummary (tiles: PrinterTile[]): { text: string, tone: TileTone } {
  if (!tiles.length) return { text: 'Empty', tone: 'off' }
  const count = (f: (t: PrinterTile) => boolean) => tiles.filter(t => !t.stale && f(t)).length
  const needing = count(t => needsYou(t.state))
  const printing = count(t => t.state === 'printing')
  const ready = count(t => t.state === 'ready')
  if (needing) return { text: `${needing} needs you`, tone: 'warn' }
  if (ready === tiles.length) return { text: 'All ready', tone: 'ok' }
  const parts: string[] = []
  if (printing) parts.push(`${printing} printing`)
  if (ready) parts.push(`${ready} ready`)
  const rest = tiles.length - printing - ready
  if (rest) parts.push(`${rest} other`)
  return { text: parts.join(' · '), tone: printing ? 'run' : 'off' }
}

function group (id: string, name: string, tiles: PrinterTile[], editable: boolean): TileGroup {
  const summary = groupSummary(tiles)
  return { id, name, tiles, summary: summary.text, summaryTone: summary.tone, editable }
}

/**
 * The Printers page from what this browser knows: what is printing now,
 * your groups, what was found on this network and is not yours yet, and
 * what is offline (U6: Found and Offline fill themselves). A printer that
 * is printing shows in Printing now and stays in its group; an offline one
 * stays in its group too, marked Offline (I-133), and one in no group is
 * listed under Offline.
 */
export function printersPage (src: PageSources): PrintersPage {
  const groups: TileGroup[] = []
  const offline: PrinterTile[] = []
  src.connecting?.beginPage()
  const all: PrinterTile[] = []

  // I-133: a printer in one of your groups keeps its place there when it goes
  // offline (greyed, "Offline"); only printers in no group fill Offline.
  const place = (tiles: PrinterTile[], keepOffline = false) => {
    const shown: PrinterTile[] = []
    for (const t of tiles) {
      all.push(t)
      if (t.state === 'offline' && !keepOffline) offline.push(t)
      else shown.push(t)
    }
    return shown
  }

  const { cloud, local } = src.directory
  const grouped = new Set<string>()
  // Continue the search where the last group member left off, remembering the first entry for each id.
  const byId = new Map<string | undefined, DirectoryEntry>()
  let next = 0
  const current = (id: string) => {
    while (next < cloud.length && !byId.has(id)) {
      const entry = cloud[next++]
      const key = entry.cloud?.id
      if (!byId.has(key)) byId.set(key, entry)
    }
    return byId.get(id)
  }
  // A printer that the person said has a new key takes the place its older entry has in the account's groups.
  const isNow = (id: string) => [...cloud, ...local].find(e => e.older?.some(o => o.cloud?.id === id && !(e.newKey && keyOf(o) === e.newKey.from)))
  for (const g of src.groups) {
    const members = g.printers
      .map(id => current(id) ?? isNow(id))
      .filter((e): e is DirectoryEntry => !!e && !grouped.has(e.key))
    members.forEach(e => grouped.add(e.key))
    groups.push(group(g.id, g.name, place(members.map(e => tileFor(e, src, g.name)), true), true))
  }
  // Shared with you (KAN-2257, control-ctx): a printer someone shared with
  // you and you haven't put in one of your groups has its own place, each
  // tagged with who shared it.
  const shared = cloud.filter(e => !grouped.has(e.key) && !!e.cloud?.shared)
  shared.forEach(e => grouped.add(e.key))
  const ungrouped = cloud.filter(e => !grouped.has(e.key))
  // Kept, even empty, while groups hold printers: it is where a printer is
  // dragged to take it out of its group.
  if (ungrouped.length || (src.groups.length && cloud.length > shared.length)) {
    const name = src.groups.length ? 'Not in a group' : 'Your printers'
    groups.push(group('ungrouped', name, place(ungrouped.map(e => tileFor(e, src, null))), false))
  }
  if (shared.length) {
    groups.push(group('shared', 'Shared with you', place(shared.map(e => tileFor(e, src, null)), true), false))
  }
  const saved = local.filter(e => !grouped.has(e.key))
  if (saved.length) {
    groups.push(group('saved', 'Saved in this browser', place(saved.map(e => tileFor(e, src, null))), false))
  }

  const found = src.directory.found.map(e => tileFor(e, src, null))
  const other = (src.directory.foreign ?? src.foreign ?? []).map(e => tileFor(e, src, null))
  const allKnown = [...all, ...other]
  // A printer found on this network that is printing leads too: it is
  // printing now, whoever's it is.
  const printingNow = [...all, ...found].filter(t => t.lastPrint || t.state === 'printing' || t.state === 'paused')
  const count = (f: (t: PrinterTile) => boolean) => allKnown.filter(t => !t.stale && f(t)).length
  src.connecting?.sweep()

  return {
    printingNow,
    groups: groups.filter(g => g.tiles.length || g.editable || g.id === 'ungrouped'),
    found,
    offline,
    other,
    counts: {
      printers: allKnown.length,
      printing: count(t => t.state === 'printing'),
      ready: count(t => t.state === 'ready'),
      needsYou: count(t => needsYou(t.state)),
      offline: allKnown.filter(t => t.state === 'offline').length,
      found: found.filter(t => !t.entry.elsewhere && t.state !== 'unconfirmed' && (!t.entry.beside || !!t.entry.lan || t.state === 'here' || t.state === 'new')).length
    },
    welcome: !allKnown.length && !found.length && !src.signedIn
  }
}
