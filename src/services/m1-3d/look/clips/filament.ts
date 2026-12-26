import type { Clip } from './play'
import type { MachineState } from './state'

/**
 * The filament goes in and comes out. Loaded, it runs from the spool into its hole in the base and shows through the
 * hose; empty, its end is held in the spool's edge. Loading follows the real order: the end comes off the edge, the strand
 * reaches the hole while the reel turns, then it runs up the hose. Coming out is the same way back.
 */
type S = MachineState['filament']

export const FILAMENT_IN_MS = 2600
export const FILAMENT_OUT_MS = 2200
/** The reel turns this far (radians) while the strand comes off it. */
const REEL = 2.6

const WORD: Record<S, string> = { loaded: 'loaded', empty: 'empty', unknown: 'unknown', unsensed: 'unsensed' }
const SAY: Partial<Record<S, string>> = { loaded: 'Filament is loaded.', empty: 'No filament is loaded.', unknown: 'The printer can’t tell whether filament is loaded.' }
/** How far a part of the way is done: from `a` to `b` of the whole. */
const part = (way: number, a: number, b: number) => Math.min(1, Math.max(0, (way - a) / (b - a)))

export const filament: Clip<S, { way: number }> = {
  name: 'filament',
  of: m => m.filament,
  // Without a sensor, or not known, no filament is claimed: it stays as it was drawn, at first out.
  rest: (s, drawn) => ({ way: s === 'loaded' ? 1 : s === 'empty' || s === 'unsensed' ? 0 : (drawn?.way ?? 0) > 0.5 ? 1 : 0 }),
  move: (_from, to) => to === 'loaded' ? { name: 'load', ms: FILAMENT_IN_MS } : to === 'unknown' ? { name: 'unsure', ms: 400 } : { name: 'unload', ms: FILAMENT_OUT_MS },
  show: ({ way }, look) => {
    // The strand runs from the spool on the spine: without either there is none to draw.
    if (!look.spool || look.spineOut > 0.2) {
      look.strand = look.tail = look.hoseFilled = 0
      return
    }
    look.tail = 1 - part(way, 0, 0.14)
    look.strand = part(way, 0.12, 0.62)
    look.hoseFilled = part(way, 0.6, 1)
    look.reel += look.strand * REEL
  },
  word: s => WORD[s],
  say: s => SAY[s] ?? ''
}
