import { shortDuration } from '@/util/short-duration'
import { listingText } from '@/services/muon-cloud/listing'
import { offlineForBrowser } from '@/services/muon-cloud/local-presence'
import type { PrintersPage, PrinterTile, TileJob, TileTone } from './model'

export type GridFilter = 'all' | 'online' | 'printing' | 'finishing' | 'attention' | 'idle' | 'offline'

export interface StripItem {
  id: GridFilter;
  label: string;
  count: number;
  tone: 'all' | TileTone;
}

export interface StatusStripModel {
  items: StripItem[];
  finishingKeys: Set<string>;
}

export interface FinishClockData {
  label: string;
  /** Remaining arc fraction (0.05..1) drawn clockwise from 12 o'clock. */
  fraction: number;
  title: string;
}

/** Printers with <= 30 min left count as finishing soon when multiple prints run. */
export const FINISHING_SOON_SEC = 30 * 60

/** "14 min" or "2 h 5 min", used by the top strip and finish-clock tooltip. */
export function formatFinishMinutes (seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60))
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return rest ? `${hours} h ${rest} min` : `${hours} h`
}

/** Cloud timestamps are seconds, local reads are milliseconds. */
export function lastSeenSeconds (tile: PrinterTile): number {
  return Math.max(tile.entry.cloud?.last_seen || 0, (tile.lastContactAt || 0) / 1000)
}

export function answeredLabel (ms?: number): string {
  if (ms == null || ms < 0 || ms >= 60_000) return ''
  return ms < 100 ? 'answered in under 0.1 s' : `answered in ${(ms / 1000).toFixed(1)} s`
}

export function rowDetail (tile: PrinterTile, busy: boolean): string {
  if (tile.stale) return tile.label
  if (tile.state === 'unconfirmed') return tile.detail && tile.detail !== tile.label ? `${tile.label} · ${tile.detail}` : tile.label
  if (busy) return 'Connecting…'
  if (tile.state === 'printing') return tile.label === 'Printing' ? 'Printing' : `Printing · ${tile.label}`
  return tile.state === 'ready' && tile.detail ? `Ready · ${tile.detail}` : tile.detail
}

/** "2 h ago", "14 min ago", "3 d ago", or null when last seen is unknown. */
export function formatLastSeenAge (lastSeenSec: number | null | undefined, nowMs: number = Date.now()): string | null {
  if (!lastSeenSec || lastSeenSec <= 0) return null
  const deltaSec = Math.max(0, Math.floor(nowMs / 1000 - lastSeenSec))
  if (deltaSec < 60) return 'just now'
  const minutes = Math.round(deltaSec / 60)
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 48) return `${hours} h ago`
  const days = Math.round(hours / 24)
  return `${days} d ago`
}

/** Whether a tile falls into the "needs attention" bucket (paused, error, or locked). */
export function isNeedsAttention (tile: Pick<PrinterTile, 'state'>): boolean {
  return tile.state === 'error' || tile.state === 'paused' || tile.state === 'locked'
}

/** Keep the strip and card in sync when the browser loses its cloud connection: the same rule as the card (local-presence.ts, KAN-12454). */
export function isCardOffline ({ state, entry }: PrinterTile, browserOnline: boolean): boolean {
  return state === 'offline' || (state !== 'unconfirmed' && offlineForBrowser(entry, browserOnline))
}

/**
 * Top strip items above the printer grid (V3-SPEC §1.6):
 * e.g. "All · 7", "2 printing", "1 finishing in 14 min", "1 needs attention", "3 idle", "1 offline".
 */
export function buildStatusStrip (tiles: PrinterTile[], browserOnline = true): StatusStripModel {
  const matching = (filter: GridFilter) => tiles.filter(t => matchesStatusFilter(t, filter, undefined, browserOnline))
  const online = matching('online')
  const printing = matching('printing')
  const timed = printing.filter(t => t.job?.secondsLeft != null && t.job.secondsLeft > 0)
  const soon = timed.filter(t => (t.job!.secondsLeft!) <= FINISHING_SOON_SEC)
  let finishing: PrinterTile[] = []
  if (soon.length) {
    finishing = soon
  } else if (timed.length) {
    const minSec = Math.min(...timed.map(t => t.job!.secondsLeft!))
    finishing = timed.filter(t => t.job!.secondsLeft === minSec)
  }
  const finishingKeys = new Set(finishing.map(t => t.key))

  const attention = matching('attention')
  const idle = matching('idle')
  const offline = matching('offline')

  const items: StripItem[] = [
    { id: 'all', label: `All · ${tiles.length}`, count: tiles.length, tone: 'all' },
    { id: 'online', label: `${online.length} online`, count: online.length, tone: 'ok' }
  ]

  if (printing.length) {
    items.push({ id: 'printing', label: `${printing.length} printing`, count: printing.length, tone: 'run' })
  }
  if (finishing.length) {
    const minSec = Math.min(...finishing.map(t => t.job!.secondsLeft!))
    items.push({
      id: 'finishing',
      label: `${finishing.length} finishing in ${formatFinishMinutes(minSec)}`,
      count: finishing.length,
      tone: 'run'
    })
  }
  if (attention.length) {
    items.push({
      id: 'attention',
      label: `${attention.length} needs attention`,
      count: attention.length,
      tone: attention.some(t => t.state === 'error') ? 'err' : 'warn'
    })
  }
  if (idle.length) {
    items.push({ id: 'idle', label: `${idle.length} idle`, count: idle.length, tone: 'ok' })
  }
  if (offline.length) {
    items.push({ id: 'offline', label: `${offline.length} offline`, count: offline.length, tone: 'off' })
  }

  return { items, finishingKeys }
}

/** True when a tile matches the active status strip filter. */
export function matchesStatusFilter (
  tile: PrinterTile,
  filter: GridFilter,
  finishingKeys?: ReadonlySet<string>,
  browserOnline = true
): boolean {
  if (filter === 'all') return true
  // A filter keeps the printer and its menu. The dated pill distinguishes it from live readings.
  if (tile.lastState && filter !== 'offline') {
    // A card that says Offline is not counted as online beside it (KAN-12453). It stays under its last state, with its stop.
    if (filter === 'online') return !isCardOffline(tile, browserOnline)
    if (filter === 'printing') return tile.lastState === 'printing'
    if (filter === 'attention') return isNeedsAttention({ state: tile.lastState })
    if (filter === 'idle') return tile.lastState === 'ready'
    return false
  }
  // A saved printer that has not been checked yet may be either, so it stays under both until that is known.
  if (tile.state === 'unconfirmed' && tile.entry.section !== 'found' && tile.entry.detail !== listingText('silent')) {
    return filter === 'online' || filter === 'offline'
  }
  if ((tile.stale && !tile.lastState) || tile.state === 'unconfirmed' || (tile.entry.section === 'found' && tile.entry.beside?.access === 'locked')) return false
  if (isCardOffline(tile, browserOnline)) return filter === 'offline'
  switch (filter) {
    // A pending connection alone doesn't confirm a live printer; one on this network is there, read yet or not.
    case 'online': return tile.state === 'ready' || tile.state === 'printing' || isNeedsAttention(tile) ||
      tile.state === 'here' || tile.state === 'new'
    case 'printing': return tile.state === 'printing'
    case 'finishing':
      if (finishingKeys) return finishingKeys.has(tile.key)
      return tile.state === 'printing' && tile.job?.secondsLeft != null && tile.job.secondsLeft > 0
    case 'attention': return isNeedsAttention(tile)
    case 'idle': return tile.state === 'ready'
    case 'offline': return tile.state === 'unreachable'
  }
}

/** Collects every unique printer tile shown across a PrintersPage's sections for strip counting. */
export function stripCandidateTiles ({ groups, offline, other, found }: Pick<PrintersPage, 'groups' | 'offline' | 'other' | 'found'>): PrinterTile[] {
  const seen = new Set<string>()
  const out: PrinterTile[] = []
  const add = (tile: PrinterTile) => {
    if (!seen.has(tile.key)) {
      seen.add(tile.key)
      out.push(tile)
    }
  }
  for (const g of groups) {
    for (const tile of g.tiles) add(tile)
  }
  for (const tile of offline) add(tile)
  for (const tile of other) add(tile)
  for (const tile of found) add(tile)
  return out
}

/** Every printer on the page, one found under an open menu too. */
export function everyTile (page: Parameters<typeof stripCandidateTiles>[0] & Pick<PrintersPage, 'late'>): PrinterTile[] {
  return [...stripCandidateTiles(page), ...page.late ?? []]
}

/** State pill copy & tone for the §1.6 card. */
export function cardStatePill (tile: PrinterTile, nowMs: number = Date.now()): { label: string, tone: TileTone } {
  if (tile.stale) return { label: tile.label, tone: 'off' }
  switch (tile.state) {
    case 'printing': return { label: 'Printing', tone: 'run' }
    case 'ready': return { label: 'Idle', tone: 'ok' }
    case 'paused': return { label: 'Paused', tone: 'warn' }
    case 'error': return { label: 'Needs attention', tone: 'err' }
    case 'locked': return { label: 'Needs attention', tone: 'warn' }
    case 'offline': {
      const age = formatLastSeenAge(lastSeenSeconds(tile), nowMs)
      return { label: age ? `Offline · last seen ${age}` : 'Offline', tone: 'off' }
    }
    case 'unreachable': return { label: tile.stalled ? 'Not reachable' : 'Offline', tone: 'off' }
    default: return { label: tile.label, tone: tile.tone }
  }
}

/**
 * A printer nothing has answered for: "Not reachable" (KAN-9445), unless a status we really read from it carries a
 * time (ms), when it reads "Offline · last seen <time>". The cloud record's own last_seen says when the service last
 * heard of the printer, not when it answered, so it is never used here.
 */
export function unreachablePill (tile: PrinterTile, reportedAtMs?: number | null, nowMs: number = Date.now()): { label: string, tone: TileTone } {
  const age = reportedAtMs ? formatLastSeenAge(reportedAtMs / 1000, nowMs) : null
  return { label: age ? `Offline · last seen ${age}` : 'Not reachable', tone: 'off' }
}

/** Finish-clock ring readout when a print's time remaining is known. */
export function finishClockData (job: TileJob | null | undefined): FinishClockData | null {
  if (!job || typeof job.secondsLeft !== 'number' || !Number.isFinite(job.secondsLeft) || job.secondsLeft <= 0) {
    return null
  }
  const remaining = typeof job.progress === 'number' && Number.isFinite(job.progress)
    ? Math.max(0.05, Math.min(1, 1 - job.progress / 100))
    : 0.25
  return {
    label: shortDuration(job.secondsLeft),
    fraction: remaining,
    title: `Finishes in ${formatFinishMinutes(job.secondsLeft)}`
  }
}

export type PrintersViewMode = 'cards' | 'list'

/** Parse `?view=grid|list` into the page's view mode (or null if absent/invalid). An old `?view=bench` link opens the grid. */
export function parseViewQuery (raw: unknown): PrintersViewMode | null {
  const value = Array.isArray(raw) ? raw[0] : raw
  if (value === 'grid' || value === 'cards' || value === 'bench') return 'cards'
  if (value === 'list') return 'list'
  return null
}

/** Serialise the page's view mode into the `?view=` query value. */
export function viewToQuery (view: PrintersViewMode): 'grid' | 'list' {
  return view === 'cards' ? 'grid' : view
}
