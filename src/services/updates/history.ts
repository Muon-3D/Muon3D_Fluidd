import Vue from 'vue'
import type { AuxUpdateStatus } from './model'

/**
 * Settings › Updates history: the installs and roll-backs this printer
 * reports (`history` on /update/status, when it has one), else the ones
 * this browser followed to their end, newest first.
 */
export type HistoryOutcome = 'updated' | 'rolled_back' | 'failed'

export interface HistoryEntry {
  version: string | null;
  outcome: HistoryOutcome;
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
    .map(item => {
      const i = (item ?? {}) as { version?: string, outcome?: string, finished_at?: string }
      const at = i.finished_at ? Date.parse(i.finished_at) : NaN
      if (!OUTCOMES.includes(i.outcome as HistoryOutcome) || !Number.isFinite(at)) return null
      return { version: i.version ?? null, outcome: i.outcome as HistoryOutcome, at }
    })
    .filter((e): e is HistoryEntry => !!e)
    .sort((a, b) => b.at - a.at)
    .slice(0, HISTORY_MAX)
}

/** The printer's own list on /update/status (`history`), when it reports one. */
export function printerHistory (status: AuxUpdateStatus | null): HistoryEntry[] | null {
  return parseHistory((status as { history?: unknown } | null)?.history)
}

export const HISTORY_PATH = '/server/aux/update/history'

/**
 * Firmware before MuonOS #635 does not put `history` on /update/status; its list is only at
 * GET /update/history (a bare array, or `{ history }`, or Moonraker's `{ result }` around either).
 * null when the route fails or says nothing usable: the caller shows what this browser followed.
 */
export async function fetchPrinterHistory (get: (url: string) => Promise<{ status: number, data?: unknown }>): Promise<HistoryEntry[] | null> {
  try {
    const r = await get(HISTORY_PATH)
    if (r.status < 200 || r.status >= 300) return null
    let body = r.data as { result?: unknown, history?: unknown } | unknown[] | null | undefined
    if (body && !Array.isArray(body) && 'result' in body) body = body.result as typeof body
    if (body && !Array.isArray(body) && typeof body === 'object') body = (body as { history?: unknown }).history as unknown[]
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
