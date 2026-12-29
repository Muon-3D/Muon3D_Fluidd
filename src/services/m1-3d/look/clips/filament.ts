import { besideSpool, type Look } from './look'
import type { Clip } from './play'
import type { MachineState } from './state'
import { ontoSpine, SPOOL_MS, SPOOL_OFF_MS, UNLOAD_MS } from './fold'

/**
 * The filament goes in and comes out. Loaded, its thread runs from the spool into its hole in the base and through the clear
 * hose up to the toolhead. Empty, the end is held in the spool's edge, and in the hose there is only its cable. Loading
 * follows the real order: the end comes off the edge, the thread reaches the hole while the reel turns, then its end travels
 * through the hose. Coming out is the same way back. If the printer can't say, the thread's way to the hole is there in grey
 * dashes, and nothing in the hose; without a sensor there is neither thread nor loose end.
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

/** The filament as far in as `way` says, 0 out to 1 at the nozzle: its thread from the spool, the end of it, and the hose. */
export function thread (look: Look, way: number, said: Word): void {
  look.reel -= look.strand * REEL
  look.strand = look.tail = look.hoseFilled = 0
  look.strandDoubt = false
  // The thread runs from the spool: without it there is none to draw.
  if (!look.spool) return
  if (said === 'unknown' && way >= 0) {
    if (look.spoolOff > 0) return
    look.strand = 1
    look.strandDoubt = true
    return
  }
  look.tail = said === 'unsensed' ? 0 : 1 - part(way, 0, 0.14)
  look.strand = part(way, 0.12, 0.62)
  look.hoseFilled = part(way, 0.6, 1)
  look.reel += look.strand * REEL
}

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
  move: (from, { filament: to, folded }, around) => {
    if (folded) return from.folded ? null : { name: 'put-away', ms: from.filament === 'loaded' ? UNLOAD_MS + SPOOL_OFF_MS : SPOOL_OFF_MS }
    // Another record at the same time: first its spool goes on (colour.ts, which shows none where nothing was on record).
    const known = around.was.colour !== 'unknown' && around.now.colour !== 'unknown'
    const spool = known && to === 'loaded' && around.now.change === 'spool' && (around.now.colour !== around.was.colour || around.now.material !== around.was.material) ? SPOOL_MS : 0
    return spool ? { name: 'load', ms: FILAMENT_IN_MS, wait: spool } : to === 'loaded' ? { name: 'load', ms: around.drawn.way < -0.5 ? FILAMENT_IN_MS + SPOOL_OFF_MS : FILAMENT_IN_MS, ...(around.drawn.way < 0 ? ontoSpine(around) : {}) } : to === 'unknown' ? { name: 'unsure', ms: 400 } : { name: 'unload', ms: FILAMENT_OUT_MS }
  },
  show: ({ way }, look, { filament: now, folded }, was, machine) => {
    // Flow shows a loaded strand even without a sensor. Keep the reported state and never overrule a run-out.
    if (machine.extruding && !folded && !machine.runOut && now !== 'empty') {
      look.loaded = 1
      const angle = look.reel
      thread(look, 1, 'loaded')
      // The sensor did not report a load. Adding a strand must not add a loading turn.
      if (now !== 'loaded') look.reel = angle
      return
    }
    look.spoolOff = Math.max(0, -way)
    besideSpool(look, Math.min(look.spoolOff, 1 - look.spoolOff) * 4)
    look.loaded = Math.max(0, way)
    thread(look, way, folded ? 'empty' : now)
  },
  word: ({ filament }) => WORD[filament],
  say: ({ filament }, was) => filament === was.filament ? '' : SAY[filament] ?? ''
}
