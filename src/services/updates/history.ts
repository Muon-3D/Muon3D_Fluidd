import Vue from 'vue'
import { parseChannel, type AuxUpdateStatus, type OtaChannel } from './model'

/**
 * Settings › Updates history: the installs and roll-backs this printer
 * reports (`history` on /update/status, when it has one), else the ones
 * this browser followed to their end, newest first.
 */
export type HistoryOutcome = 'updated' | 'rolled_back' | 'failed'

export interface HistoryEntry {
  version: string | null;
  outcome: HistoryOutcome;
  channel?: OtaChannel | null;
  /** When it ended, ms. */
  at: number;
}

export const HISTORY_MAX = 10

export const updateHistory = Vue.observable({
  printer: '',
  entries: [] as HistoryEntry[]
})

const storageKey = (printer: string) => `muon3d.update.history.${printer}`

export function loadHistory (printer: string): HistoryEntry[] {
  if (printer === updateHistory.printer) return updateHistory.entries
  updateHistory.printer = printer
  try {
    const raw = localStorage.getItem(storageKey(printer))
    const list = raw ? JSON.parse(raw) : []
    updateHistory.entries = Array.isArray(list) ? list : []
  } catch {
    updateHistory.entries = []
  }
  return updateHistory.entries
}

/** An install this browser followed has ended: keep it (once). */
export function recordOutcome (printer: string, entry: HistoryEntry) {
  const entries = loadHistory(printer)
  if (entries.some(e => e.version === entry.version && e.outcome === entry.outcome && Math.abs(e.at - entry.at) < 60 * 60 * 1000)) return
  updateHistory.entries = [entry, ...entries].slice(0, HISTORY_MAX)
  try {
    localStorage.setItem(storageKey(printer), JSON.stringify(updateHistory.entries))
  } catch { /* private window */ }
}

const OUTCOMES: HistoryOutcome[] = ['updated', 'rolled_back', 'failed']

/** `[{ version, outcome, finished_at }]` as the printer reports it: newest first, only usable rows. */
export function parseHistory (list: unknown): HistoryEntry[] | null {
  if (!Array.isArray(list)) return null
  return list
    .map((item): HistoryEntry | null => {
      const i = (item ?? {}) as { channel?: unknown, version?: string, outcome?: string, finished_at?: string }
      const at = i.finished_at ? Date.parse(i.finished_at) : NaN
      if (!OUTCOMES.includes(i.outcome as HistoryOutcome) || !Number.isFinite(at)) return null
      return { channel: parseChannel(i.channel), version: i.version ?? null, outcome: i.outcome as HistoryOutcome, at }
    })
    .filter((e): e is HistoryEntry => !!e)
    .sort((a, b) => b.at - a.at)
    .slice(0, HISTORY_MAX)
}

function statusRows (status: AuxUpdateStatus | null) {
  return (status as { history?: unknown } | null)?.history
}

function undated (row: { outcome?: HistoryOutcome, finished_at?: string | null } | null) {
  return !!row?.outcome && OUTCOMES.includes(row.outcome) &&
    (!row.finished_at || !Number.isFinite(Date.parse(row.finished_at)))
}

export function needsHistoryAudit (status: AuxUpdateStatus | null): boolean {
  const rows = statusRows(status)
  return !Array.isArray(rows) || rows.some(undated) || (!!rows.length && !parseHistory(rows)?.length)
}

// Ignore poll order and unrelated status changes, but count repeated attempts.
export function historyAuditKey (printer: string, status: AuxUpdateStatus | null): string | null {
  if (!needsHistoryAudit(status)) return null
  const rows = statusRows(status)
  const missing = Array.isArray(rows)
    ? rows.filter(undated).map(row => JSON.stringify([row.version, row.outcome, row.channel])).sort()
    : null
  return JSON.stringify([printer, missing])
}

/** Keep dated status rows even when the audit route fails or only returns part of the log. */
export function printerHistory (status: AuxUpdateStatus | null, audit?: HistoryEntry[] | null): HistoryEntry[] | null {
  const rows = statusRows(status)
  const parsed = parseHistory(rows)
  if (!parsed || !Array.isArray(rows) || !rows.length) return parsed
  if (!parsed.length) return null
  if (!audit) return parsed
  // A version can be tried more than once. Consume only unmatched audit
  // entries, one per missing outcome, without replacing status metadata.
  const missing = rows.filter(undated)
  for (const entry of audit) {
    if (!missing.length) break
    if (parsed.some(row => row.version === entry.version && row.outcome === entry.outcome && row.at === entry.at)) continue
    const index = missing.findIndex(row => row.version === entry.version && row.outcome === entry.outcome)
    if (index < 0) continue
    missing.splice(index, 1)
    parsed.push(entry)
  }
  return parsed.sort((a, b) => b.at - a.at).slice(0, HISTORY_MAX)
}

export const HISTORY_PATH = '/server/aux/update/history'

/**
 * The real /update/history row (MuonOS update_routes.py:140-149, ota_models.py:1136-1155):
 * `{ id, at, from_version, to_version, initiated_by, state: pending|installed|rolled_back|not_activated, finished_at }`.
 * pending is not an outcome yet and is skipped; version is the one it went to; finished_at falls back to at.
 */
const STATE_OUTCOME: Record<string, HistoryOutcome> = { installed: 'updated', rolled_back: 'rolled_back', not_activated: 'failed' }

export function parseEntries (list: unknown): HistoryEntry[] | null {
  if (!Array.isArray(list)) return null
  return list
    .map((item): HistoryEntry | null => {
      const i = (item ?? {}) as { channel?: unknown, to_version?: string, state?: string, finished_at?: string | null, at?: string | null }
      const outcome = i.state && Object.prototype.hasOwnProperty.call(STATE_OUTCOME, i.state) ? STATE_OUTCOME[i.state] : null
      const when = i.finished_at ?? i.at
      const at = when ? Date.parse(when) : NaN
      if (!outcome || !Number.isFinite(at)) return null
      return { channel: parseChannel(i.channel), version: i.to_version ?? null, outcome, at }
    })
    .filter((e): e is HistoryEntry => !!e)
    .sort((a, b) => b.at - a.at)
    .slice(0, HISTORY_MAX)
}

/**
 * Firmware before MuonOS #635 does not put `history` on /update/status; its list is only at
 * GET /update/history: `{ entries: [...] }`, which Moonraker wraps as `{ result: { entries } }`
 * (a bare `[{version, outcome, finished_at}]` or `{ history }` is read too).
 * null when the route fails or says nothing usable: the caller shows what this browser followed.
 */
export async function fetchPrinterHistory (get: (url: string) => Promise<{ status: number, data?: unknown }>): Promise<HistoryEntry[] | null> {
  try {
    const r = await get(HISTORY_PATH)
    if (r.status < 200 || r.status >= 300) return null
    let body = r.data as Record<string, unknown> | unknown[] | null | undefined
    if (body && !Array.isArray(body) && typeof body === 'object' && 'result' in body) body = body.result as typeof body
    if (body && !Array.isArray(body) && typeof body === 'object') {
      if (Array.isArray(body.entries)) return parseEntries(body.entries)
      return parseHistory(body.history)
    }
    return parseHistory(body)
  } catch {
    return null
  }
}

/** What a history row says. */
export function historyLine (entry: HistoryEntry, printerName: string): string {
  if (entry.outcome === 'updated') return 'Installed'
  if (entry.outcome === 'rolled_back') return `Didn't finish, so ${printerName} went back to the version it had`
  return "Didn't install; nothing changed"
}
