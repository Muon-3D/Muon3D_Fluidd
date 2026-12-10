import { shortDuration } from '@/util/short-duration'
import type { PrinterTile, TileGroup, TileJob, TileTone } from './model'

export type GridFilter = 'all' | 'printing' | 'finishing' | 'attention' | 'idle' | 'offline' | 'shared'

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

export interface BenchGroup {
  id: string;
  name: string;
  tiles: PrinterTile[];
  editable: boolean;
}

export interface FinishClockData {
  label: string;
  /** Remaining arc fraction (0.05..1) drawn clockwise from 12 o'clock. */
  fraction: number;
  title: string;
}

/** Printers with <= 30 min left count as finishing soon when multiple prints run. */
export const FINISHING_SOON_SEC = 30 * 60

export const NOZZLE_HEAT_MAX = 300
export const PLATE_HEAT_MAX = 120

/** "14 min" or "2 h 5 min", used by the top strip and finish-clock tooltip. */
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

/** Whether a tile falls into the "needs attention" bucket (paused, error, or locked). */
export function isNeedsAttention (tile: Pick<PrinterTile, 'state'>): boolean {
  return tile.state === 'error' || tile.state === 'paused' || tile.state === 'locked'
}

/**
 * Top strip items above the printer grid (V3-SPEC §1.6):
 * e.g. "All · 7", "2 printing", "1 finishing in 14 min", "1 needs attention", "3 idle", "1 offline".
 */
export function buildStatusStrip (tiles: PrinterTile[]): StatusStripModel {
  const printing = tiles.filter(t => t.state === 'printing')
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

  const attention = tiles.filter(isNeedsAttention)
  const idle = tiles.filter(t => t.state === 'ready')
  const offline = tiles.filter(t => t.state === 'offline' || t.state === 'unreachable')

  const items: StripItem[] = [
    { id: 'all', label: `All · ${tiles.length}`, count: tiles.length, tone: 'all' }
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

  const shared = tiles.filter(t => !!t.sharedBy)
  if (shared.length) {
    items.push({ id: 'shared', label: `${shared.length} shared with you`, count: shared.length, tone: 'all' })
  }

  return { items, finishingKeys }
}

/** The filter to keep: a chip that has gone from the strip (its last printer left) must not leave an empty grid. */
export function filterStillOffered (filter: GridFilter, items: ReadonlyArray<Pick<StripItem, 'id'>>): GridFilter {
  return filter === 'all' || items.some(item => item.id === filter) ? filter : 'all'
}

/** True when a tile matches the active status strip filter. */
export function matchesStatusFilter (
  tile: PrinterTile,
  filter: GridFilter,
  finishingKeys?: ReadonlySet<string>
): boolean {
  switch (filter) {
    case 'all': return true
    case 'printing': return tile.state === 'printing'
    case 'finishing':
      if (finishingKeys) return finishingKeys.has(tile.key)
      return tile.state === 'printing' && tile.job?.secondsLeft != null && tile.job.secondsLeft > 0
    case 'attention': return isNeedsAttention(tile)
    case 'idle': return tile.state === 'ready'
    case 'offline': return tile.state === 'offline' || tile.state === 'unreachable'
    case 'shared': return !!tile.sharedBy
  }
}

/**
 * Group printers into benches by location when a location is known, else into one group.
 * Location is read from `tile.location` (when available) or `tile.groupName`.
 */
export function groupPrintersIntoBenches (
  tiles: PrinterTile[],
  fallbackName = 'Printers'
): BenchGroup[] {
  if (!tiles.length) return []

  const locationOf = (tile: PrinterTile): string | null => {
    const raw = (tile.location ?? tile.groupName ?? '').trim()
    return raw || null
  }

  const located = new Map<string, PrinterTile[]>()
  const unlocated: PrinterTile[] = []

  for (const tile of tiles) {
    const loc = locationOf(tile)
    if (loc) {
      const list = located.get(loc)
      if (list) list.push(tile)
      else located.set(loc, [tile])
    } else {
      unlocated.push(tile)
    }
  }

  if (!located.size) {
    return [{ id: 'all', name: fallbackName, tiles: unlocated, editable: false }]
  }

  const benches: BenchGroup[] = []
  let index = 0
  for (const [name, list] of located.entries()) {
    benches.push({
      id: `bench-${++index}`,
      name,
      tiles: list,
      editable: false
    })
  }
  if (unlocated.length) {
    benches.push({
      id: 'bench-other',
      name: 'Other',
      tiles: unlocated,
      editable: false
    })
  }
  return benches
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

export type PrintersViewMode = 'cards' | 'list' | 'bench'

/** Parse `?view=grid|list|bench` into the page's view mode (or null if absent/invalid). */
export function parseViewQuery (raw: unknown): PrintersViewMode | null {
  const value = Array.isArray(raw) ? raw[0] : raw
  if (value === 'grid' || value === 'cards') return 'cards'
  if (value === 'list') return 'list'
  if (value === 'bench') return 'bench'
  return null
}

/** Serialise the page's view mode into the `?view=` query value. */
export function viewToQuery (view: PrintersViewMode): 'grid' | 'list' | 'bench' {
  return view === 'cards' ? 'grid' : view
}
