import { LETS_GO, type V3 } from '../rig'
import { FALL_MS } from '../fall'
import { timeOf, type Clip } from './play'
import type { MachineState } from './state'
import { foldPlan, ontoSpine, PLATE_AWAY_MS, PRINT_AWAY_MS } from './fold'

/**
 * The glass plate comes off and goes back, its clip with it: it snaps up on its pin, comes out of the hooks at that angle,
 * is laid down on the table beside the machine and stays there for as long as the printer says it is off; then it is picked
 * up from there, comes in at the angle, hooks in at the back and snaps down flat (rig.ts glassAt). With a print on it, it is
 * laid down turned over, the print standing on the glass. Before it is put back on, a finished print falls off it as a body
 * would (fall.ts), lies on the table for a moment and is gone. In the middle of a print it goes back with what is on it,
 * since the printer lets one do that and print on.
 * Not known: it stays where it was last seen, paler. Never "off" from a guess.
 */
interface PlateState { plate: MachineState['plate'], told: MachineState['plate'], folded: boolean, loaded: boolean, kept: boolean }
/** `over`: turned over on its way, 0 or 1: as it was when it came off. */
type Drawn = { off: number, seen: number, over: number }

export const PLATE_OFF_MS = PLATE_AWAY_MS
export const PLATE_ON_MS = 2300
export const PLATE_OFF_WITH_PRINT_MS = PRINT_AWAY_MS
export const PLATE_ON_WITH_PRINT_MS = 5400
/** Once it has fallen the print lies there so long, and is gone so long after, ms. */
export const LIES_MS = 600
const FADES_MS = 500
/** To be kept in the picture: the far corner of the plate as it is turned over beside the machine; and where a print comes to lie. */
const KEPT: V3[] = [[250, 66, 130]]
const FALLEN: V3[] = [[300, -150, 170], [250, -150, 250]]
const smooth = (t: number) => { const k = Math.min(1, Math.max(0, t)); return k * k * (3 - 2 * k) }
const over = ({ loaded }: PlateState, drawn: Drawn | null) => drawn && drawn.off > 1e-6 ? drawn.over : +loaded

const WORDS: Partial<Record<PlateState['plate'], string>> = { on: 'The build plate is on.', off: 'The build plate is off.', unknown: 'The printer is checking the build plate.' }

export const plate: Clip<PlateState, Drawn> = {
  name: 'plate',
  // `laid` is what the page knows of the drawing; a printer that keeps count of its plate says it itself.
  // On a folded spine there is no room for one, whatever its sensor reads: it is wired through the spine.
  of: m => ({ plate: m.spine === 'folded' ? 'off' : m.plate, told: m.plate, folded: m.spine === 'folded', loaded: m.laid ?? (m.part === 'growing' || m.part === 'left'), kept: m.part === 'growing' }),
  same: (a, b) => a.plate === b.plate && a.told === b.told,
  rest: (s, drawn) => ({
    off: s.plate === 'off' || (s.plate === 'unknown' && (drawn?.off ?? 0) > 0.5) ? 1 : 0,
    seen: s.plate === 'unknown' ? 0.45 : 1,
    over: over(s, drawn)
  }),
  move: (from, to, around) => {
    const { was, now, drawn } = around
    if (to.plate === 'off') return { name: 'remove', ms: to.loaded ? PLATE_OFF_WITH_PRINT_MS : PLATE_OFF_MS, from: { over: over(to, drawn) }, wait: now.spine === 'folded' && was.spine !== 'folded' ? foldPlan(was).plate : 0 }
    if (to.plate === 'unknown') return { name: 'unsure', ms: 400, from: { over: over(to, drawn) } }
    // Also by way of "unknown", which is what a printer says while it looks again.
    if (from.plate !== 'off' && drawn.off < 0.5) return { name: 'settle', ms: 400, from: { over: over(to, drawn) } }
    return from.loaded ? { name: 'return-print', ms: from.kept ? PLATE_OFF_WITH_PRINT_MS : PLATE_ON_WITH_PRINT_MS, ...ontoSpine(around) } : { name: 'return-empty', ms: PLATE_ON_MS, ...ontoSpine(around) }
  },
  show: ({ off, seen, over }, look, now, was) => {
    look.plateOff = off
    look.plateOver = over > 0.5
    look.plateSeen *= seen
    if (off <= 0) return
    if (look.plateOver) look.watch = { amount: smooth((off - 0.3) / 0.2) * smooth((1 - off) / 0.2), keep: KEPT }
    // What it carries is what was on it when it was taken off.
    const taken = now.plate === 'off' ? now : was?.plate === 'off' || was?.plate === 'unknown' ? was : null
    if (!taken?.loaded) return
    look.partSeen = 1
    if (taken.kept || now.plate !== 'on') return
    // On its way back, once it is steep, the print lets go. From there it goes by the time, not by the plate's way.
    const ms = (timeOf(1 - off) - timeOf(1 - LETS_GO)) * PLATE_ON_WITH_PRINT_MS
    if (ms <= 0) return
    look.partFallen = Math.min(FALL_MS, ms)
    look.partSeen = 1 - Math.min(1, Math.max(0, ms - FALL_MS - LIES_MS) / FADES_MS)
    if (look.partSeen > 0) look.watch = { amount: 1, keep: FALLEN }
  },
  word: ({ told }) => told === 'unsensed' ? 'on' : told,
  // Folded down, the spine has the say: its plate can't be read then.
  say: ({ told, folded }, was) => told === was.told || folded ? '' : WORDS[told] ?? ''
}
