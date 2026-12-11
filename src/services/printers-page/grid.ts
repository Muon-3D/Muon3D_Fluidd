import { shortDuration } from '@/util/short-duration'
import type { PrinterTile, TileGroup, TileJob, TileTone } from './model'

export type GridFilter = 'all' | 'printing' | 'idle' | 'offline'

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

/** "14 min" or "2 h 5 min", used by the finish-clock tooltip. */
export function formatFinishMinutes (seconds: number): string {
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

const doneClock = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', hour12: false })
const doneDay = new Intl.DateTimeFormat(undefined, { weekday: 'short' })

/** "15:47" today, "Wed 15:47" another day: the done time in storyboard 2.1's printing chip. */
export function formatDoneAt (deadlineMs: number, nowMs: number = Date.now()): string {
  const date = new Date(deadlineMs)
  const time = doneClock.format(date)
  return date.toDateString() === new Date(nowMs).toDateString() ? time : `${doneDay.format(date)} ${time}`
}

/**
 * Status strip chips above the printer grid (storyboard 2.1):
 * "All · 3", "1 printing · done 15:47", "1 idle", "1 offline".
 * The done time is said only when one printer is printing and its finish is known.
 */
export function buildStatusStrip (tiles: PrinterTile[], nowMs: number = Date.now()): StatusStripModel {
  const printing = tiles.filter(t => t.state === 'printing')
  const idle = tiles.filter(t => t.state === 'ready')
  const offline = tiles.filter(t => t.state === 'offline' || t.state === 'unreachable')

  const items: StripItem[] = [
    { id: 'all', label: `All · ${tiles.length}`, count: tiles.length, tone: 'all' }
  ]

  if (printing.length) {
    let label = `${printing.length} printing`
    const secondsLeft = printing.length === 1 ? printing[0].job?.secondsLeft : null
    if (secondsLeft != null && Number.isFinite(secondsLeft) && secondsLeft > 0) {
      label += ` · done ${formatDoneAt(nowMs + secondsLeft * 1000, nowMs)}`
    }
    items.push({ id: 'printing', label, count: printing.length, tone: 'run' })
  }
  if (idle.length) {
    items.push({ id: 'idle', label: `${idle.length} idle`, count: idle.length, tone: 'ok' })
  }
  if (offline.length) {
    items.push({ id: 'offline', label: `${offline.length} offline`, count: offline.length, tone: 'off' })
  }

  return { items }
}

/** True when a tile matches the active status strip filter. */
export function matchesStatusFilter (
  tile: PrinterTile,
  filter: GridFilter
): boolean {
  switch (filter) {
    case 'all': return true
    case 'printing': return tile.state === 'printing'
    case 'idle': return tile.state === 'ready'
    case 'offline': return tile.state === 'offline' || tile.state === 'unreachable'
  }
}

/** Collects every unique printer tile shown across a PrintersPage's sections for strip counting. */
export function stripCandidateTiles (
  groups: TileGroup[],
  offline: PrinterTile[],
  other: PrinterTile[]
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
  for (const tile of offline) add(tile)
  for (const tile of other) add(tile)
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
