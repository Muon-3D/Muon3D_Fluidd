import type { Around, Move } from './play'
import type { MachineState } from './state'

/**
 * Folding the spine away, in the order the real parts allow. What is still there goes first: the filament comes out and the
 * spool comes off, the plate comes off (with its print), the toolhead goes to the side and the plate's carriage to the top,
 * the lever goes up; and only when that is up is the spine lifted out of its seat and folded forward onto the middle of the
 * base. With its hose unplugged the toolhead then slides over against it (flush.ts). Each of these is the business of its own
 * clip; here is only when it begins. What the printer had said to be gone or open already takes no time: it isn't done twice.
 * Unfolding is the way back, as far as the printer reports it: the toolhead clears the way, the spine comes up and sinks into
 * its seat, everything else after it.
 */
export const UNLOAD_MS = 1500
export const SPOOL_OFF_MS = 2000
/** One spool off and another on. */
export const SPOOL_MS = 4200
export const PLATE_AWAY_MS = 2300
export const PRINT_AWAY_MS = 3100
export const ASIDE_MS = 900
/** With the camera coming round to see it. */
export const LEVER_MS = 1900
export const LEVER_CLOSE_MS = 3000
/** So long before the end of that it is down. */
const LEVER_SEEN_MS = 900
export const FOLD_MS = 2900
export const UNFOLD_MS = 2700
export const FLUSH_MS = 800
/** What hangs on the spine waits so long for it to be locked, once it is up; then it is shown as it is reported. */
export const LOCK_MS = 3000
/** One thing begins a little before the last has come to rest. */
const EARLY = 0.88

export interface Plan { filament: number, plate: number, aside: number, lever: number, spine: number }

/** When each begins, ms from the word that the spine is folded; `was`: the machine as it was until then. */
export function foldPlan (was: MachineState): Plan {
  // Without a sensor for it nobody knows, and it is drawn as there.
  const loaded = was.filament === 'loaded'
  const plate = (loaded ? UNLOAD_MS + SPOOL_OFF_MS : SPOOL_OFF_MS) * EARLY
  const aside = plate + (was.plate === 'off' ? 0 : was.laid && was.part !== 'growing' ? PRINT_AWAY_MS : PLATE_AWAY_MS) * EARLY
  const lever = aside + ASIDE_MS * EARLY
  return { filament: 0, plate, aside, lever, spine: lever + (was.lever === 'open' ? ASIDE_MS * (1 - EARLY) : LEVER_MS) + 100 }
}

/**
 * When something goes back onto the spine: not before that is up, and, right after it has come up, once it is locked, as a
 * person does it. It isn't held back for long: what the printer reports is shown.
 */
export function ontoSpine ({ was, busy, since }: Around): Pick<Move<any>, 'wait' | 'until' | 'most' | 'after'> {
  // The clips of the spine and its lever come before these (index.ts), so their ways are known, with what they wait for
  // themselves. The camera goes to the lever and back; on its way back the next thing may begin.
  const wait = Math.max(busy('spine'), busy('lever') - LEVER_SEEN_MS)
  const left = was.spine === 'folded' ? wait + LOCK_MS : was.spine === 'up' ? Math.max(wait, UNFOLD_MS - since('spine')) + LOCK_MS - Math.max(0, since('spine') - UNFOLD_MS) : 0
  return left > 0 ? { wait, until: m => m.lever === 'closed' || m.lever === 'unsensed', most: left, after: LEVER_CLOSE_MS - LEVER_SEEN_MS } : { wait }
}
