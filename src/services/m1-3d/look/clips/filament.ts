import type { Clip } from './play'
import type { MachineState } from './state'
import { SPOOL_OFF_MS, UNFOLD_MS, UNLOAD_MS } from './fold'

/**
 * The filament goes in and comes out. Loaded, its thread runs from the spool into its hole in the base, and a fine line of
 * its colour stands at both ends of the hose; the hose itself stays dark, as it is. Empty, the end is held in the spool's
 * edge. Loading follows the real order: the end comes off the edge, the thread reaches the hole while the reel turns, then a
 * soft light of its colour goes up the hose once. Coming out is the same way back. If the printer can't say, the thread's
 * way is there in grey dashes; without a sensor there is neither thread nor loose end.
 */
type Word = MachineState['filament']
/** `spool`: there is room for one; folded down there is none. */
interface S { filament: Word, folded: boolean }

export const FILAMENT_IN_MS = 2600
export const FILAMENT_OUT_MS = 2200
/** The reel turns this far (radians) while the strand comes off it. */
const REEL = 2.6

const WORD: Record<Word, string> = { loaded: 'loaded', empty: 'empty', unknown: 'unknown', unsensed: 'unsensed' }
const SAY: Partial<Record<Word, string>> = { loaded: 'Filament is loaded.', empty: 'No filament is loaded.', unknown: 'The printer can’t tell whether filament is loaded.' }
/** How far a part of the way is done: from `a` to `b` of the whole. */
const part = (way: number, a: number, b: number) => Math.min(1, Math.max(0, (way - a) / (b - a)))

/** `way`: 1 loaded, 0 out with its end held in the spool's edge, -1 the spool off its holder too. */
export const filament: Clip<S, { way: number }> = {
  name: 'filament',
  of: m => ({ filament: m.filament, folded: m.spine === 'folded' }),
  same: (a, b) => a.filament === b.filament && a.folded === b.folded,
  // Not known: it stays as it was drawn, at first out. A spool that came off for the spine comes back with its filament.
  rest: ({ filament: s, folded }, drawn) => {
    const now = drawn?.way ?? 0
    return { way: folded ? -1 : s === 'loaded' ? 1 : now < -0.5 ? -1 : s === 'unknown' && now > 0.5 ? 1 : 0 }
  },
  move: (from, { filament: to, folded }, { was, busy }) => {
    if (folded) return from.folded ? null : { name: 'put-away', ms: from.filament === 'loaded' ? UNLOAD_MS + SPOOL_OFF_MS : SPOOL_OFF_MS }
    const wait = was.spine === 'folded' ? UNFOLD_MS : busy('spine')
    return to === 'loaded' ? { name: 'load', ms: from.folded ? FILAMENT_IN_MS + SPOOL_OFF_MS : FILAMENT_IN_MS, wait } : to === 'unknown' ? { name: 'unsure', ms: 400 } : { name: 'unload', ms: FILAMENT_OUT_MS }
  },
  show: ({ way }, look, { filament: now, folded }) => {
    look.strand = look.tail = look.hoseFilled = 0
    look.spoolOff = Math.max(0, -way)
    // The thread runs from the spool: without it there is none to draw.
    if (!look.spool) return
    if (now === 'unknown' && !folded && way >= 0) {
      look.strand = 1
      look.strandDoubt = true
      return
    }
    look.tail = now === 'unsensed' ? 0 : 1 - part(way, 0, 0.14)
    look.strand = part(way, 0.12, 0.62)
    look.hoseFilled = part(way, 0.6, 1)
    look.reel += look.strand * REEL
  },
  word: ({ filament }) => WORD[filament],
  say: ({ filament }, was) => filament === was.filament ? '' : SAY[filament] ?? ''
}
