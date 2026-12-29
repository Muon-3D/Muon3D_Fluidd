import type { V3 } from '../rig'
import type { Clip } from './play'

/**
 * The purge line before a print: a thick line on the glass, to fill the nozzle. The line itself is what the printer
 * reports, drawn where it is laid (live-sync.ts PlateTrace), and it stays on the plate beside the print. Only the camera is
 * the clip's: it hangs from the glass and is flat, so while it is drawn the view comes nearer and looks from higher up.
 */
export const NEAR_MS = 1100
// World coordinates of the middle of X136..199, Y0.9..6.8, on the underside of the glass.
const OVER: V3 = [67.5, -70, -86]
const LANE: V3 = [0, -70, 59]

export const purge: Clip<boolean, { near: number }> = {
  name: 'purge',
  of: m => !!m.purging,
  rest: now => ({ near: now ? 1 : 0 }),
  // Between two lines of it nothing is laid for a moment: it doesn't turn back for that.
  move: (_, to) => to ? { name: 'near', ms: NEAR_MS } : { name: 'back', ms: 1400, wait: 700 },
  show: ({ near }, look, now, was, machine) => {
    if (near <= 0) return
    // The corner's passes lie side by side in 6 mm, behind satin glass: only close by are they seen apart, and the reel still turns behind them.
    look.watch ??= machine.purgeCorner
      ? { amount: near, pitch: 0.82, yaw: -0.8, at: OVER, closer: 4.6 }
      : { amount: near, pitch: 0.62, at: LANE, closer: 1.5 }
  },
  word: now => now ? 'purging' : 'none',
  say: now => now ? 'Drawing the purge line on the plate.' : ''
}
