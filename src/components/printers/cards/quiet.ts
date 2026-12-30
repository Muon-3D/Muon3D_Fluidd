/**
 * When the pictures on the cards may move: only while no printer on All printers is doing anything, as far as anyone can
 * tell. Whatever is not known counts against it, with one exception: a printer that is switched off must not keep the
 * pictures still for good (most people with several printers have one that is off). A stop cannot reach such a printer
 * anyway, and any press or key ends the pictures at once. Other people's printers nearby count only by their own fresh
 * word. Nothing here asks a printer anything.
 */
import type { PrinterStatus } from '@/services/muon-cloud/status'
import { statusFor, type PrinterTile } from '@/services/printers-page/model'

export type Verdict = 'idle' | 'busy' | 'unknown'

/** A read older than this says nothing about now. */
export const FRESH_MS = 60_000

/** A printer that went quiet while busy or hot holds for this long after that reading: somebody may be trying to reach it. */
export const HOLD_MS = 30 * 60_000

/** The last thing known of a printer: whether it was busy or hot, and when that was read. */
export interface Known { busy: boolean, at: number }

export interface QuietFacts {
  /** The account's and this browser's lists of printers have been read. */
  listed: boolean
  /** An emergency stop is pressed, on its way, or still shows its outcome. */
  stop: boolean
  /** The page is searching for printers: one that looks switched off may yet be found. */
  looking: boolean
  /** What was last known of each printer, kept by the caller and added to here, so that it outlives the reading. */
  seen: Map<string, Known>
  tiles: PrinterTile[]
  cloud: Record<string, PrinterStatus>
  /** The printer this tab has a connection open to, from its own socket. */
  open: { connected: boolean, ready: boolean, state: string, print: string, heaters: Array<{ target?: number | null }> }
  now: number
}

const BUSY = ['printing', 'paused', 'busy']
const OVER = ['standby', 'complete', 'cancelled']

function heaters (targets: Array<number | null | undefined>): Verdict {
  if (targets.some(t => typeof t === 'number' && t > 0)) return 'busy'
  return targets.length && targets.every(t => t === 0) ? 'idle' : 'unknown'
}

function openVerdict ({ open }: QuietFacts): Verdict {
  if (BUSY.includes(open.print) || BUSY.includes(open.state)) return 'busy'
  const heat = heaters(open.heaters.map(h => h.target))
  if (heat === 'busy') return 'busy'
  return open.ready && OVER.includes(open.print) ? heat : 'unknown'
}

const busyReading = (status: PrinterStatus) => BUSY.includes(status.state ?? '') ||
  heaters([status.extruder?.target, status.bed?.target]) === 'busy'

/** The service's read and this network's read of one printer, whichever there are. */
function readings ({ entry }: PrinterTile, facts: QuietFacts): PrinterStatus[] {
  const cloud = entry.cloud ? facts.cloud[entry.cloud.id] : undefined
  return [cloud, entry.lan?.health?.status].filter((s): s is PrinterStatus => !!s)
}

const fresh = (status: PrinterStatus, facts: QuietFacts) => status.reachable && facts.now - status.updatedAt <= FRESH_MS

/** The newest thing known of a printer, from its retained reads and from what this page saw before; kept for later. */
function lastKnown (tile: PrinterTile, facts: QuietFacts): Known | undefined {
  const { entry } = tile
  const ids = [entry.cloud?.id, entry.endpointId, tile.key].filter((id): id is string => !!id)
  const known: Known[] = ids.map(id => facts.seen.get(id)).filter((k): k is Known => !!k)
  for (const status of readings(tile, facts)) {
    // A read that failed since keeps what the last good one said, and when (lastContactAt).
    const at = status.reachable ? status.updatedAt : status.lastContactAt
    if (at && status.state) known.push({ at, busy: busyReading(status) })
  }
  if (tile.state === 'printing' || tile.state === 'paused') known.push({ at: facts.now, busy: true })
  if (entry.active && facts.open.connected) known.push({ at: facts.now, busy: openVerdict(facts) === 'busy' })
  if (!known.length) return undefined
  const newest = known.reduce((a, b) => b.at > a.at || (b.at === a.at && b.busy) ? b : a)
  for (const id of ids) facts.seen.set(id, newest)
  return newest
}

/** Heard on this network, and neither on the account, nor saved here, nor open in this tab. */
const somebodyElses = ({ entry }: PrinterTile) =>
  entry.section === 'found' && !entry.cloud && !entry.saved?.length && !entry.active && !entry.foreign

function tileVerdict (tile: PrinterTile, facts: QuietFacts): Verdict {
  const last = lastKnown(tile, facts)
  const printing = tile.state === 'printing' || tile.state === 'paused'
  const all = readings(tile, facts)
  if (all.some(status => fresh(status, facts) && busyReading(status))) return 'busy'
  if (somebodyElses(tile)) return printing && !all.length ? 'busy' : 'idle'
  if (printing) return 'busy'
  // Settled as off: no way reaches it and nothing is looking for it. Only what it was last doing can still hold.
  if (tile.state === 'offline' || tile.state === 'unreachable') {
    if (facts.looking) return 'unknown'
    return last?.busy && facts.now - last.at < HOLD_MS ? 'unknown' : 'idle'
  }
  if (tile.state !== 'ready') return 'unknown'
  const { entry } = tile
  if (entry.foreign) {
    const status = entry.foreign.status
    if (!status) return 'unknown'
    const heat = heaters(status.temps.map(t => t.target))
    if (heat === 'busy') return 'busy'
    const old = status.tempsExpired || (status.tempsAt !== undefined && facts.now - status.tempsAt > FRESH_MS)
    return status.state === 'idle' && !old ? heat : 'unknown'
  }
  // Its own socket speaks for the printer this tab is on: see openVerdict.
  if (entry.active) return facts.open.connected ? 'idle' : 'unknown'
  const status = statusFor(entry, facts.cloud, facts.now)
  if (!status?.reachable || !(facts.now - status.updatedAt <= FRESH_MS)) return 'unknown'
  if (status.state && BUSY.includes(status.state)) return 'busy'
  const heat = heaters([status.extruder?.target, status.bed?.target])
  if (heat === 'busy') return 'busy'
  return status.state && OVER.includes(status.state) ? heat : 'unknown'
}

export function verdict (facts: QuietFacts): Verdict {
  if (facts.stop) return 'busy'
  const all = facts.tiles.map(tile => tileVerdict(tile, facts))
  if (facts.open.connected) all.push(openVerdict(facts))
  if (all.includes('busy')) return 'busy'
  return !facts.listed || all.includes('unknown') ? 'unknown' : 'idle'
}
