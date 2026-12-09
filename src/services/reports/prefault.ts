/**
 * The pre-fault buffer (KAN-7224, additions of 8 Dec): an in-memory, time-windowed ring of the last ~30 s of the
 * printer's and this client's events, so a report about a fault can show what led up to it.
 *
 * - Records, redacted: every console/gcode response line, Klipper state changes, status deltas from the Moonraker
 *   socket (temperatures and targets, toolhead position and homed axes, print state, MCU and system stats),
 *   websocket connects and drops, and client errors. A status delta keeps only a fixed list of fields: never a file
 *   name.
 * - Pruned by age on every write, and capped (entries and serialized bytes), whichever comes first.
 * - Nothing persists and nothing is ever sent continuously. On a fault (a recovery incident, or a client crash the
 *   auto-report path caught) the buffer is copied and frozen; the last copy stays in memory.
 * - The copy leaves the browser only inside a manual report's logs bundle, as `prefault.json`, when "Include printer
 *   logs" is on. It is never part of the automatic crash event (ADR Decision 6).
 * - Installed only when the reports flag is on (`install.ts`); until then every entry point returns at once.
 */
import Vue from 'vue'
import type { Store } from 'vuex'
import type { RootState } from '@/store/types'
import { recoveryState } from '@/services/recovery/controller'
import type { IncidentKind } from '@/services/recovery/model'
import { redact } from './redact'

/** How far back the buffer reaches. */
export const PREFAULT_WINDOW_MS = 30_000
export const PREFAULT_MAX_ENTRIES = 5000
export const PREFAULT_MAX_BYTES = 1024 * 1024
/** A string kept in an entry is cut to this many characters. */
export const PREFAULT_TEXT_CHARS = 500

export type PrefaultKind = 'console' | 'klippy_state' | 'status' | 'socket' | 'client_error' | 'fault'

export interface PrefaultEntry {
  /** Milliseconds since the epoch. */
  t: number;
  kind: PrefaultKind;
  data: unknown;
}

export interface PrefaultSnapshot {
  /** Why it was taken: a recovery incident kind or `client_crash`. */
  reason: string;
  /** When, in milliseconds since the epoch. */
  at: number;
  windowMs: number;
  entries: PrefaultEntry[];
  /** The printer it belongs to (its API address), or null when there was none. */
  scope: string | null;
}

/** The recovery incidents that count as a fault (`src/services/recovery/model.ts`). */
export const FAULT_KINDS: readonly IncidentKind[] = ['klippy_shutdown', 'klippy_error_mcu', 'klippy_error', 'klippy_disconnected']

interface Stored extends PrefaultEntry {
  bytes: number;
}

let installed = false
let head = 0
let buffer: Stored[] = []
let totalBytes = 0
let snapshot: PrefaultSnapshot | null = null
let crashSnapshot: PrefaultSnapshot | null = null
let scopeOf: () => string | null = () => null
let removers: Array<() => void> = []

function cut (text: string): string {
  const clean = redact(text)
  return clean.length > PREFAULT_TEXT_CHARS ? clean.slice(0, PREFAULT_TEXT_CHARS) : clean
}

/** Strings redacted and cut, everything else as it is, to any depth. */
function clean (value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return cut(value)
  if (Array.isArray(value)) return depth > 4 ? [] : value.map(v => clean(v, depth + 1))
  if (value && typeof value === 'object') {
    if (depth > 4) return {}
    const out: Record<string, unknown> = {}
    for (const [key, v] of Object.entries(value as Record<string, unknown>)) out[key] = clean(v, depth + 1)
    return out
  }
  return value
}

function prune (now: number) {
  const oldest = now - PREFAULT_WINDOW_MS
  while (head < buffer.length && (buffer[head].t < oldest || buffer.length - head > PREFAULT_MAX_ENTRIES || totalBytes > PREFAULT_MAX_BYTES)) {
    totalBytes -= buffer[head].bytes
    head++
  }
  // Drop the dead front now and then, so a push stays O(1) amortised.
  if (head > 1024 && head > buffer.length / 2) {
    buffer = buffer.slice(head)
    head = 0
  }
}

/** Adds one event. Free when the buffer is not installed. */
export function recordPrefault (kind: PrefaultKind, data: unknown, t: number = Date.now()): void {
  if (!installed) return
  let safe: unknown
  let bytes: number
  try {
    safe = clean(data)
    bytes = (JSON.stringify(safe) ?? '').length + 32
  } catch {
    return
  }
  if (bytes > PREFAULT_MAX_BYTES) return
  buffer.push({ t, kind, data: safe, bytes })
  totalBytes += bytes
  prune(t)
}

/** What is in the buffer now, oldest first (pruned as of `now`). */
export function currentPrefault (now: number = Date.now()): PrefaultEntry[] {
  if (installed) prune(now)
  const out: PrefaultEntry[] = []
  for (let i = head; i < buffer.length; i++) {
    const { t, kind, data } = buffer[i]
    out.push({ t, kind, data })
  }
  return out
}

function capture (reason: string, now: number): PrefaultSnapshot {
  recordPrefault('fault', { reason }, now)
  return Object.freeze({
    reason: cut(reason),
    at: now,
    windowMs: PREFAULT_WINDOW_MS,
    entries: currentPrefault(now).map(e => Object.freeze({ ...e })),
    scope: scopeOf()
  }) as PrefaultSnapshot
}

/**
 * Copies the buffer and keeps the copy as the printer-fault snapshot (a Klipper recovery incident). The live buffer
 * carries on; the copy never changes, and a client crash never replaces it.
 */
export function freezePrefault (reason: string, now: number = Date.now()): PrefaultSnapshot | null {
  if (!installed) return null
  snapshot = capture(reason, now)
  return snapshot
}

/**
 * The snapshot a manual report carries, if it belongs to the printer in context (or there is no printer to compare):
 * the printer-fault snapshot first, else the one a client crash froze.
 */
export function lastPrefault (scope: string | null = scopeOf()): PrefaultSnapshot | null {
  for (const snap of [snapshot, crashSnapshot]) {
    if (!snap) continue
    if (scope !== null && snap.scope !== null && snap.scope !== scope) continue
    return snap
  }
  return null
}

/** The snapshot as the bundle's `prefault.json`. */
export function prefaultJson (snap: PrefaultSnapshot): string {
  return JSON.stringify({
    format: 1,
    reason: snap.reason,
    at: snap.at,
    window_ms: snap.windowMs,
    entries: snap.entries.map(({ t, kind, data }) => ({ t, kind, data }))
  })
}

/** Its serialized size in bytes: counted in the size the sheet shows. */
export function prefaultBytes (snap: PrefaultSnapshot): number {
  return new TextEncoder().encode(prefaultJson(snap)).length
}

/** A client crash the auto-report path caught: recorded, and the buffer frozen apart from the printer-fault snapshot. */
export function faultFromCrash (message: string): void {
  if (!installed) return
  recordPrefault('client_error', { message })
  crashSnapshot = capture('client_crash', Date.now())
}

// ---- what the printer tells us ----------------------------------------------------------------------------------

const HEATER = /^(?:extruder\d*|heater_bed|heater_generic .+|temperature_sensor .+|temperature_fan .+)$/
const MCU = /^mcu(?: .+)?$/

/** The fields of a `notify_status_update` worth keeping. Fixed list: a file name never gets in. */
export function compactStatus (params: Record<string, unknown>): Record<string, unknown> | null {
  const out: Record<string, unknown> = {}
  for (const [key, raw] of Object.entries(params)) {
    if (!raw || typeof raw !== 'object') continue
    const v = raw as Record<string, unknown>
    let kept: Record<string, unknown> | null = null
    if (HEATER.test(key)) kept = pick(v, ['temperature', 'target', 'power', 'speed'])
    else if (key === 'toolhead') kept = pick(v, ['position', 'homed_axes', 'extruder', 'print_time'])
    else if (key === 'print_stats') {
      kept = pick(v, ['state', 'message'])
      const info = v.info as Record<string, unknown> | undefined
      if (info && typeof info === 'object') kept = { ...kept, ...prefixed(pick(info, ['current_layer', 'total_layer']), 'layer_') }
    } else if (key === 'virtual_sdcard') kept = pick(v, ['progress', 'is_active'])
    else if (key === 'webhooks') kept = pick(v, ['state', 'state_message'])
    else if (key === 'idle_timeout') kept = pick(v, ['state'])
    else if (key === 'pause_resume') kept = pick(v, ['is_paused'])
    else if (key === 'system_stats') kept = pick(v, ['sysload', 'cputime', 'memavail'])
    else if (MCU.test(key)) kept = pick(v, ['last_stats', 'non_critical_disconnected'])
    if (kept && Object.keys(kept).length) out[key] = kept
  }
  return Object.keys(out).length ? out : null
}

function pick (from: Record<string, unknown>, keys: string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const k of keys) if (k in from) out[k] = from[k]
  return out
}

function prefixed (from: Record<string, unknown>, prefix: string): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(from)) out[prefix + k] = v
  return out
}

function onWindowError (event: ErrorEvent) {
  recordPrefault('client_error', { message: String(event.message ?? event.error ?? 'error') })
}

function onRejection (event: PromiseRejectionEvent) {
  const reason = event.reason as { message?: unknown } | string | undefined
  recordPrefault('client_error', { message: typeof reason === 'string' ? reason : String(reason?.message ?? 'unhandled rejection') })
}

let faultWatcher: Vue | null = null

/**
 * Starts recording from the store's own events. Idempotent. Called once, only with the reports flag on: the taps below
 * are a switch on the action name and a store watcher, nothing else, until an event is one worth keeping.
 */
export function installPrefault (store: Store<RootState>): void {
  if (installed) return
  installed = true
  scopeOf = () => (store.state.config?.apiUrl as string | undefined) || null

  const off = store.subscribeAction({
    before: action => {
      switch (action.type) {
        case 'socket/notifyGcodeResponse':
          recordPrefault('console', { line: String(action.payload ?? '') })
          break
        case 'socket/notifyStatusUpdate': {
          const kept = compactStatus((action.payload ?? {}) as Record<string, unknown>)
          if (kept) recordPrefault('status', kept)
          break
        }
        default:
      }
    }
  })
  removers.push(off)

  removers.push(store.watch(s => s.socket?.open, open => recordPrefault('socket', { open: !!open })))
  removers.push(store.watch(
    s => `${s.printer?.printer?.info?.state ?? ''}|${s.printer?.printer?.info?.state_message ?? ''}`,
    value => {
      const [state, ...message] = value.split('|')
      recordPrefault('klippy_state', { state, message: message.join('|') })
    }
  ))

  window.addEventListener('error', onWindowError)
  window.addEventListener('unhandledrejection', onRejection)
  removers.push(() => {
    window.removeEventListener('error', onWindowError)
    window.removeEventListener('unhandledrejection', onRejection)
  })

  // A recovery incident of a fault kind freezes the buffer once, when it starts (not at every phase it passes through).
  faultWatcher = new Vue()
  faultWatcher.$watch(
    () => {
      const incident = recoveryState.incident
      return incident && FAULT_KINDS.includes(incident.kind) ? `${incident.kind}|${incident.fingerprint}` : ''
    },
    (key: string) => {
      if (key) freezePrefault(key.split('|')[0])
    }
  )
  removers.push(() => { faultWatcher?.$destroy(); faultWatcher = null })
}

/** For tests: stops recording and forgets everything, the snapshot too. */
export function resetPrefault (): void {
  for (const remove of removers) remove()
  removers = []
  installed = false
  head = 0
  buffer = []
  totalBytes = 0
  snapshot = null
  crashSnapshot = null
  scopeOf = () => null
}

/** For tests: turns recording on without a store. */
export function installPrefaultForTest (scope: () => string | null = () => null): void {
  installed = true
  scopeOf = scope
}
