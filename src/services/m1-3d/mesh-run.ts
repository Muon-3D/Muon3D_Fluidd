import { meshTouches, parseProbeLine, type MeshPlan, type ProbeTouch } from '@/services/maintenance/live-probe'
import type { Mesh } from './look/clips/state'

/**
 * The bed measurement under way as the 3D view shows it: only while it really runs, only places the printer has touched, and
 * the ones to come only from the printer's own list for this very measurement.
 *
 * Homing touches the plate too, and a print's start publishes its list anew each time (_BED_MESH_PLAN), up to a second later on
 * this page than the line that announces it. Until then the page still has the list of the print before.
 */
export interface ConsoleLine { message: string, time?: number }

/** The printer says that it measures from here on, and has worked out where. */
const BEGINS = /\bBED MESH: probing\b/
const DONE = /\bMesh Bed Leveling Complete\b/
/** The list comes gathered with everything else, once a second (socketClient.ts): one no newer than this may be the old one, s. */
export const LIST_COMES_S = 1.5
/** The finished heights stay to be seen, s. */
export const SEEN_S = 2.5
/** Nothing for so long, and it isn't measuring any more; a warm-up or a slow lift is shorter. */
const SILENT_S = 60

export interface MeshFacts {
  lines: readonly ConsoleLine[];
  /** The list the printer has published, and when it last changed here, s. */
  plan: MeshPlan | null;
  planAt: number;
  /** The printer is at work, and "level the bed" was pressed on this page. */
  busy: boolean;
  asked: boolean;
  /** Two heights at one place further apart than this are measured again, mm (samples_tolerance). */
  apart: number;
  /** s, the clock of the lines. */
  now: number;
}

/** Heights as the printer takes them: two too far apart are thrown away, and it begins again there. */
export function settled (heights: readonly number[], apart: number): number {
  let run: number[] = []
  for (const [i, z] of heights.entries()) {
    run.push(z)
    if (Math.max(...run) - Math.min(...run) > apart && i < heights.length - 1) run = []
  }
  return run.reduce((a, b) => a + b, 0) / run.length
}

export function meshSeen ({ lines, plan, planAt, busy, asked, apart, now }: MeshFacts): Mesh | null {
  if (!busy && !asked) return null
  let begins: number | null = null
  let done: number | null = null
  const touches: ProbeTouch[] = []
  for (let i = lines.length - 1; i >= 0; i--) {
    const { message, time = 0 } = lines[i]
    if (DONE.test(message)) {
      // An earlier measurement's end, or this one's.
      if (touches.length) break
      done = time
      continue
    }
    if (BEGINS.test(message)) {
      begins = time
      break
    }
    const touch = parseProbeLine(message, time)
    if (touch) touches.unshift(touch)
  }
  const last = touches[touches.length - 1]?.time ?? begins ?? -Infinity
  // Over, the heights are seen for a moment; then the plate is a plate again.
  if (now - last > SILENT_S || (done !== null && now - done > SEEN_S)) return null
  const places = meshTouches(touches)
  // Without the printer's word for it, one place alone may be homing's.
  if (begins === null && places.length < 2) return null
  const own = begins !== null && plan && (planAt >= begins - 0.5 || now - begins >= LIST_COMES_S) ? plan : null
  const fits = own && places.every(([p]) => own.some(([x, y]) => Math.abs(p.x - x) <= 0.5 && Math.abs(p.y - y) <= 0.5))
  return {
    points: places.map(taps => {
      const heights = taps.map(t => t.z)
      return { x: taps[0].x, y: taps[0].y, z: settled(heights, apart), taps: heights }
    }),
    planned: fits ? own.map(([x, y]) => [x, y]) : null,
    over: done !== null
  }
}
