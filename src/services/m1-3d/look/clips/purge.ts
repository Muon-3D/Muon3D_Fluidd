import type { V3 } from '../rig'
import type { Clip } from './play'

/**
 * The purge line before a print: a short thick line beside it, to fill the nozzle. The line itself is what the printer
 * reports, drawn where it is laid (live-sync.ts PlateTrace), and it stays on the plate beside the print. Only the camera is
 * the clip's: it hangs from the glass and is flat, so while it is drawn the view comes nearer and looks from higher up.
 */
export const NEAR_MS = 1100
const OVER: V3 = [0, 0, 44]

export const purge: Clip<boolean, { near: number }> = {
  name: 'purge',
  of: m => !!m.purging,
  rest: now => ({ near: now ? 1 : 0 }),
  // Between two lines of it nothing is laid for a moment: it doesn't turn back for that.
  move: (_, to) => to ? { name: 'near', ms: NEAR_MS } : { name: 'back', ms: 1400, wait: 700 },
  show: ({ near }, look) => {
    if (near > 0) look.watch ??= { amount: near, pitch: 0.62, at: OVER, closer: 1.5 }
  },
  word: now => now ? 'purging' : 'none',
  say: now => now ? 'Drawing the purge line on the plate.' : ''
}
