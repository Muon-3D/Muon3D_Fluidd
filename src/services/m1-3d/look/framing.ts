import { at, GLASS, glassAt, HOSE_END, HOSE_ROOT, hosePath, id, plugAt, rootAt, SPOOL, type V3 } from './rig'

/** Seen from the left of the front, from above; lower while a print hangs from the glass, so that it can be seen. */
export const HOME = { yaw: -0.50, pitch: 0.43 }
export const HOME_PRINT = { yaw: -0.60, pitch: 0.215 }
/** From so far away. */
export const DIST = 1100

/** What the stage has to show whole: the base, the column, the glass, the head's reach and the hose. The spool may touch the edge. */
export interface Shown { plate: number, spool: boolean, /** Beside the machine lie the plate, and the hose. */ laid: boolean, unplugged: boolean, /** The spine is folded: all of it is low, and the machine can come nearer. */ folded: boolean }
export function corners ({ plate, spool, laid, unplugged, folded }: Shown): V3[] {
  const out: V3[] = []
  const box = (x: number[], y: number[], z: number[]) => { for (const a of x) for (const b of y) for (const c of z) out.push([a, b, c]) }
  if (folded) box([-124, 124], [-157, -66], [-124, 128])
  else {
    box([-124, 124], [-157, -104], [-112, 128])
    box([-34, 34], [108], [-140, -104])
    if (spool) box([-SPOOL.flange * 0.72, SPOOL.flange * 0.72], [SPOOL.y + SPOOL.flange * 0.72], [SPOOL.z])
  }
  if (laid) for (const x of [-GLASS.x, GLASS.x]) for (const z of [-GLASS.z, GLASS.z]) out.push(at(LYING, [x, 0, z]))
  else if (!folded) box([-GLASS.x, GLASS.x], [plate], [-GLASS.z, GLASS.z])
  // The hose, all of it: as it lies there, or its loop to the front.
  out.push(...unplugged ? HOSE_LYING : HOSE_LOOP)
  return out
}
/** The plate as it lies on the table. */
export const LYING = glassAt(id(), 1)
/** The hose as it lies there with its two connectors; and its loop to the front, with the toolhead anywhere near the middle of its way. */
const around = (line: V3[], r = 12) => line.flatMap(([x, y, z]): V3[] => [[x - r, y, z], [x + r, y, z], [x, y, z + r], [x, y, z - r]])
const HOSE_LYING: V3[] = [...around(hosePath(0, 0, 13, 1)), ...[plugAt(0, 0, 1), rootAt(1)].flatMap((m, i) => around([at(m, i ? HOSE_ROOT.face : HOSE_END.face)], 18))]
const HOSE_LOOP: V3[] = [-40, 40].flatMap(x => [-40, 20].flatMap(z => around(hosePath(x, z, 13).slice(4, 10))))

/** And on its way there: what else has to be seen while it is carried. */
export const HOSE_CARRIED: V3[] = [0.35, 0.5, 0.65, 0.8].flatMap(off => around(hosePath(0, 0, 9, off)))
