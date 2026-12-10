import { shortDuration } from '@/util/short-duration'
import { isNewCard, type PrinterTile, type TileGroup, type TileJob, type TileTone } from './model'

export type GridFilter = 'all' | 'printing' | 'attention' | 'idle' | 'offline' | 'new'

export interface StripItem {
  id: GridFilter;
  label: string;
  count: number;
  tone: 'all' | TileTone;
}

export interface StatusStripModel {
  items: StripItem[];
}

export interface FinishClockData {
  label: string;
  /** Remaining arc fraction (0.05..1) drawn clockwise from 12 o'clock. */
  fraction: number;
  title: string;
}

export const NOZZLE_HEAT_MAX = 300
export const PLATE_HEAT_MAX = 120

/** "14 min" or "2 h 5 min", used by the top strip and finish-clock tooltip. */
function formatFinishMinutes (seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60))
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return rest ? `${hours} h ${rest} min` : `${hours} h`
}

/** "last seen 2 h ago", "last seen 14 min ago", "last seen 3 d ago", or null when unknown. */
export function formatLastSeen (lastSeenSec: number | null | undefined, nowMs: number = Date.now()): string | null {
  if (!lastSeenSec || lastSeenSec <= 0) return null
  const deltaSec = Math.max(0, Math.floor(nowMs / 1000 - lastSeenSec))
  if (deltaSec < 60) return 'last seen just now'
  const minutes = Math.round(deltaSec / 60)
  if (minutes < 60) return `last seen ${minutes} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 48) return `last seen ${hours} h ago`
  const days = Math.round(hours / 24)
  return `last seen ${days} d ago`
}

/** Whether a tile falls into the "needs attention" bucket (paused, error, or locked). */
export function isNeedsAttention (tile: Pick<PrinterTile, 'state'>): boolean {
  return tile.state === 'error' || tile.state === 'paused' || tile.state === 'locked'
}

/** The clock time a print finishes, "15:47", from the seconds left. */
export function formatDoneClock (secondsLeft: number, nowMs: number = Date.now()): string {
  return new Date(nowMs + secondsLeft * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })
}

/**
 * Top strip items above the printer grid and list (storyboard v3, frame 2.1):
 * "All · 3", "1 printing · done 15:47", "1 idle", "1 offline". The printing chip
 * says when the first print finishes; there is no separate "finishing" chip.
 */
export function buildStatusStrip (tiles: PrinterTile[], nowMs: number = Date.now()): StatusStripModel {
  const printing = tiles.filter(t => t.state === 'printing')
  const timed = printing.filter(t => t.job?.secondsLeft != null && t.job.secondsLeft > 0)
  const attention = tiles.filter(isNeedsAttention)
  const idle = tiles.filter(t => t.state === 'ready')
  const offline = tiles.filter(t => t.state === 'offline' || t.state === 'unreachable')
  // A printer nobody has set up is not yet one of yours: "All" leaves it out and "n new" counts it (frame 2.22a).
  const fresh = tiles.filter(isNewCard)
  const mine = tiles.length - fresh.length

  const items: StripItem[] = [
    { id: 'all', label: `All · ${mine}`, count: mine, tone: 'all' }
  ]

  if (printing.length) {
    const done = timed.length ? ` · done ${formatDoneClock(Math.min(...timed.map(t => t.job!.secondsLeft!)), nowMs)}` : ''
    items.push({ id: 'printing', label: `${printing.length} printing${done}`, count: printing.length, tone: 'run' })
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
  if (fresh.length) {
    items.push({ id: 'new', label: `${fresh.length} new`, count: fresh.length, tone: 'info' })
  }

  return { items }
}

/** True when a tile matches the active status strip filter. */
export function matchesStatusFilter (tile: PrinterTile, filter: GridFilter): boolean {
  switch (filter) {
    case 'all': return true
    case 'printing': return tile.state === 'printing'
    case 'attention': return isNeedsAttention(tile)
    case 'idle': return tile.state === 'ready'
    case 'offline': return tile.state === 'offline' || tile.state === 'unreachable'
    case 'new': return isNewCard(tile)
  }
}

/**
 * Whether the status strip is shown. With nothing saved it still shows for printers that have answered (frame 2.14),
 * but not when the only printers nearby are New cards: they speak for themselves (cos call, KAN-9303).
 */
export function showStatusStrip (savedCount: number, discoveryFirst: boolean, tiles: PrinterTile[]): boolean {
  if (savedCount === 0 && tiles.length > 0 && tiles.every(isNewCard)) return false
  return savedCount > 0 || discoveryFirst
}

/** Collects every unique printer tile shown across a PrintersPage's sections for strip counting. */
export function stripCandidateTiles (
  groups: TileGroup[],
  other: PrinterTile[],
  found: PrinterTile[] = []
): PrinterTile[] {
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
  for (const tile of other) add(tile)
  for (const tile of found) if (isNewCard(tile)) add(tile)
  return out
}

/** State pill copy & tone for the §1.6 card. */
export function cardStatePill (tile: PrinterTile, nowMs: number = Date.now()): { label: string, tone: TileTone } {
  switch (tile.state) {
    case 'printing': return { label: 'Printing', tone: 'run' }
    case 'ready': return { label: 'Idle', tone: 'ok' }
    case 'paused': return { label: 'Paused', tone: 'warn' }
    case 'error': return { label: 'Needs attention', tone: 'err' }
    case 'locked': return { label: 'Needs attention', tone: 'warn' }
    case 'offline': {
      const seen = formatLastSeen(tile.entry.cloud?.last_seen, nowMs)
      return { label: seen ? `Offline · ${seen}` : 'Offline', tone: 'off' }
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
  const seen = reportedAtMs ? formatLastSeen(reportedAtMs / 1000, nowMs) : null
  return { label: seen ? `Offline · ${seen}` : 'Not reachable', tone: 'off' }
}

/** Normalised 0..1 heat fraction for a 3 px heat stripe (0 when cold/unknown). */
export function heatFraction (temp: number | null | undefined, maxTemp: number): number {
  if (typeof temp !== 'number' || !Number.isFinite(temp) || temp <= 0) return 0
  return Math.max(0.04, Math.min(1, temp / maxTemp))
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

/** Parse `?view=grid|list` into the page's view mode (or null if absent/invalid). */
export function parseViewQuery (raw: unknown): PrintersViewMode | null {
  const value = Array.isArray(raw) ? raw[0] : raw
  if (value === 'grid' || value === 'cards') return 'cards'
  if (value === 'list') return 'list'
  return null
}

/** Serialise the page's view mode into the `?view=` query value. */
export function viewToQuery (view: PrintersViewMode): 'grid' | 'list' {
  return view === 'cards' ? 'grid' : view
}
