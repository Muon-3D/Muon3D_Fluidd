/**
 * When the pictures on the cards may move: only while every printer on All printers is known to be doing nothing.
 * Whatever is not known counts against it. Nothing here asks a printer anything.
 */
import type { PrinterStatus } from '@/services/muon-cloud/status'
import { statusFor, type PrinterTile } from '@/services/printers-page/model'

export type Verdict = 'idle' | 'busy' | 'unknown'

/** A read older than this says nothing about now. */
export const FRESH_MS = 60_000

export interface QuietFacts {
  /** The account's and this browser's lists of printers have been read. */
  listed: boolean
  /** An emergency stop is pressed, on its way, or still shows its outcome. */
  stop: boolean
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

function tileVerdict (tile: PrinterTile, facts: QuietFacts): Verdict {
  if (tile.state === 'printing' || tile.state === 'paused') return 'busy'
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
  const status = statusFor(entry, facts.cloud)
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
