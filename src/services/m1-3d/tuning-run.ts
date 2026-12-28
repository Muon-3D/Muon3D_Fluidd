import type { MachineState } from './look/clips/state'
import type { ConsoleLine } from './mesh-run'

/**
 * The resonance being tuned, out of what the printer writes meanwhile: one line for every whole frequency, two a second. The
 * axis is said at the beginning of a sweep of both, or follows: a print's start tunes X, then Y, and each is worked out before
 * the next begins. Where nothing says it, it stays unknown.
 */
const FREQUENCY = /\bTesting frequency (\d+(?:\.\d+)?) Hz/
const SAYS_AXIS = /\bTesting axis ([xy])\b|\bFINETUNE_RESONANCE: ([XY]) (?:full sweep,|narrow sweep not trusted)|^\s*SHAPER_CALIBRATE\b.*\bAXIS=([xyXY])\b/i
const FOUND = /\bCalculating the best input shaper parameters for ([xy]) axis|\bRecommended shaper_type_([xy])\b/
const STARTS_BOTH = /\bFINETUNE_RESONANCE: sweeping\b/
const ENDS = /\bRe-enabled \[input_shaper\]|^!!/
/** Nothing new for so long: it is over, or has been given up, s. The lines carry whole seconds. */
export const TUNING_SILENT_S = 4

export function shakingSeen (lines: readonly ConsoleLine[], busy: boolean, now: number): MachineState['shaking'] {
  if (!busy) return null
  let hz: number | null = null
  // The lowest of this sweep so far: it goes up by one a line, so a higher one before it belongs to another.
  let first = 0
  for (let i = lines.length - 1; i >= 0; i--) {
    const { message, time = 0 } = lines[i]
    if (now - time > (hz === null ? TUNING_SILENT_S : 300)) break
    const said = FREQUENCY.exec(message)
    if (said) {
      const v = Number(said[1])
      if (hz === null) hz = first = v
      else if (v < first) first = v
      else break
      continue
    }
    const found = FOUND.exec(message)
    if (hz === null) {
      if (found || ENDS.test(message)) return null
      continue
    }
    const axis = SAYS_AXIS.exec(message)
    if (axis) return { axis: (axis[1] ?? axis[2] ?? axis[3]).toLowerCase() as 'x' | 'y', hz, first }
    // X is done, so this is Y; and the first of both is X.
    if (found) return { axis: (found[1] ?? found[2]) === 'x' && startsBoth(lines, i) ? 'y' : 'unknown', hz, first }
    if (STARTS_BOTH.test(message)) return { axis: 'x', hz, first }
  }
  return hz === null ? null : { axis: 'unknown', hz, first }
}

/** Whether the sweeps up to here were begun for both axes. */
function startsBoth (lines: readonly ConsoleLine[], to: number): boolean {
  for (let i = to - 1; i >= Math.max(0, to - 400); i--) if (STARTS_BOTH.test(lines[i].message)) return true
  return false
}
