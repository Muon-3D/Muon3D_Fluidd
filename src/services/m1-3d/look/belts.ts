// SPDX-License-Identifier: GPL-3.0-only
// Copyright 2026 Muon 3D Technologies Limited.
import { along, move, unit, type Mat, type V3 } from './rig'
import type { Shape } from './shapes'

/**
 * The toothed belt: from the pulleys under the spine along both sides of the channel to the cross rail, round the pulleys
 * there, along the rail to its ends, round those, and back over the rail to the toolhead, which holds it.
 *
 * It isn't animated. Each point of it has its own distance from where the toolhead holds it, to the left or to the right, and
 * that never changes. Where such a point is follows from where the toolhead is drawn and from nothing else: if the picture
 * stands, the belt stands. The rest comes by itself: sideways, the two strands in the channel run against each other, and on
 * the rail the upper one goes with the toolhead and the lower one against it; back and forth, both in the channel go with the
 * rail and on the rail nothing runs; together, the sum.
 */
export type Side = 'left' | 'right'
/** The rail and what is on it move with the toolhead back and forth, the channel's strands stretch between that and the back. */
type Run = 'rail' | 'channel' | 'back'
interface Point { p: V3, /** The way its teeth face, and across it. */ teeth: V3, wide: V3, /** Mm along the belt from the middle of the rail, toolhead at 0, 0. */ far: number, run: Run }

const WIDE = 6
const THICK = 1.1
/** Half the rail and half the channel, from the machine's own model: the pulleys at the rail's ends and where it crosses the channel. */
const END = { x: 118.9, y: -98.85, z: 11.4, r: 5.5 }
const CROSS = { x: 10.2, y: -101.65, z: 6.6, r: 5.3 }
const BACK = -96
/** Behind it, where it goes round the pulleys under the spine: these stand at a slant. */
const SLANT = 0.6
/** A tooth, and the coarser mark that shows it running, mm of belt. */
export const TOOTH = 2
export const MARK = 24

/** The left half's points, from the toolhead's side of the rail to behind the channel; the right one is its mirror image. */
const HALF: Point[] = (() => {
  const list: Array<Omit<Point, 'far'>> = []
  const put = (run: Run, p: V3, teeth: V3, wide: V3) => list.push({ run, p, teeth: unit(teeth), wide: unit(wide) })
  // Over the rail, lying flat.
  put('rail', [0, END.y + END.r + 0.4, END.z], [0, 1, 0], [0, 0, 1])
  for (let i = 0; i <= 10; i++) {
    const a = Math.PI * (0.5 + i / 10)
    const out: V3 = [Math.cos(a), Math.sin(a), 0]
    put('rail', along([-END.x, END.y, END.z], out, END.r), out, [0, 0, 1])
  }
  // Back under it, turning a quarter on the way, to stand on its edge.
  const [from, to]: V3[] = [[-END.x, END.y - END.r, END.z], [-CROSS.x, CROSS.y, CROSS.z + CROSS.r]]
  for (let i = 1; i <= 14; i++) {
    const t = i / 14
    const k = Math.min(1, Math.max(0, (t - 0.06) / 0.80))
    const a = k * k * (3 - 2 * k) * Math.PI / 2
    put('rail', [0, 1, 2].map(j => from[j] + (to[j] - from[j]) * t) as V3, [0, -Math.cos(a), Math.sin(a)], [0, Math.sin(a), Math.cos(a)])
  }
  for (let i = 1; i <= 6; i++) {
    const a = Math.PI / 2 * (1 - i / 6)
    const out: V3 = [Math.cos(a), 0, Math.sin(a)]
    put('rail', along([-CROSS.x, CROSS.y, CROSS.z], out, CROSS.r), out, [0, 1, 0])
  }
  const x = CROSS.r - CROSS.x
  for (let i = 0; i <= 5; i++) {
    const a = SLANT * Math.max(0, i / 5 - 0.35) / 0.65
    put('channel', [x, CROSS.y, CROSS.z + (BACK - CROSS.z) * i / 5], [Math.cos(a), Math.sin(a), 0], [-Math.sin(a), Math.cos(a), 0])
  }
  // Round the slanted pulley, down and outwards.
  const out: V3 = [Math.cos(SLANT), Math.sin(SLANT), 0]
  for (let i = 0; i <= 6; i++) {
    const a = Math.PI / 2 * i / 6
    const teeth: V3 = [out[0] * Math.cos(a), out[1] * Math.cos(a), -Math.sin(a)]
    const middle = along([x, CROSS.y, BACK], out, -4.6)
    put('back', along(middle, teeth, 4.6), teeth, [-Math.sin(SLANT), Math.cos(SLANT), 0])
  }
  let far = 0
  return list.map((q, i) => {
    if (i) far += Math.hypot(...q.p.map((v, k) => v - list[i - 1].p[k]))
    return { ...q, far }
  })
})()
const CHANNEL = HALF.filter(q => q.run === 'channel').map(q => q.far)
/** How far along the belt the channel's strand begins, and how long it is with the toolhead at 0, 0. */
const [STARTS, LONG] = [CHANNEL[0], CHANNEL[CHANNEL.length - 1] - CHANNEL[0]]
const sideways = (side: Side) => side === 'left' ? 1 : -1

/** Where the belt's point is that is `own` mm from the toolhead's hold on it, for a toolhead that is this far from 0, 0. */
export function beltAt (side: Side, own: number, hx: number, hz: number): V3 {
  const s = sideways(side)
  // On the rail it is that far from the middle, less what the toolhead has gone to this side; behind it, less the rail's way too.
  let far = own - s * hx
  if (far > STARTS) far = far - hz > STARTS + LONG ? far - hz : STARTS + (far - STARTS) / (LONG + hz) * LONG
  let i = 1
  while (i < HALF.length - 1 && HALF[i].far < far) i++
  const [a, b] = [HALF[i - 1], HALF[i]]
  const t = (far - a.far) / Math.max(1e-6, b.far - a.far)
  const p = a.p.map((v, k) => v + (b.p[k] - v) * t) as V3
  const back = Math.min(1, Math.max(0, (far - STARTS) / LONG))
  return [p[0] * s, p[1], p[2] + hz * (1 - back)]
}

/** How far each run of it is carried or stretched for a toolhead that is so far to the front. */
export function beltPlaces (hz: number): Record<Run, Mat> {
  const long = (CROSS.z + hz - BACK) / (CROSS.z - BACK)
  const stretched = move(0, 0, BACK - BACK * long)
  stretched[10] = long
  return { rail: move(0, 0, hz), channel: stretched, back: move(0, 0, 0) }
}

export interface Belt extends Shape { runs: Record<Run, [from: number, count: number]> }
/**
 * The belt as the light shader's things are drawn (glsl.ts thingF): in place of a colour each corner has how far along the
 * belt it is, how much of the rail's way comes on top of that, and of the toolhead's: together its own distance from the
 * toolhead's hold, by which its teeth and marks are drawn.
 */
export function beltShape (): Belt {
  const v: number[] = []
  const ix: number[] = []
  const runs = {} as Belt['runs']
  /** Round the belt: its toothed face, one edge, its smooth back, the other edge; and which of these have teeth. */
  const faces = [[1, 1, 1, -1, 1], [1, -1, -1, -1, 1], [-1, -1, -1, 1, 0], [-1, 1, 1, 1, 1]]
  for (const run of ['rail', 'channel', 'back'] as const) {
    const start = ix.length
    for (const s of [1, -1]) {
      const list = HALF.filter(q => q.run === run)
      // The rail's last point is the channel's first: there is no gap between them.
      faces.forEach(([a, b, c, d, toothed], f) => {
        list.forEach((q, i) => {
          const on = run === 'rail' ? 0 : run === 'back' ? 1 : (q.far - STARTS) / LONG
          const normal = f === 0 ? q.teeth : f === 2 ? q.teeth.map(n => -n) as V3 : q.wide.map(n => n * (f === 1 ? -1 : 1)) as V3
          for (const [t, w] of [[a, b], [c, d]]) {
            const p = along(along(q.p, q.teeth, t * THICK / 2), q.wide, w * WIDE / 2)
            v.push(p[0] * s, p[1], p[2], normal[0] * s, normal[1], normal[2], q.far, on, s, toothed ? 7 : 8)
          }
          if (!i) return
          const n = v.length / 10 - 4
          ix.push(n, n + 1, n + 2, n + 1, n + 3, n + 2)
        })
      })
    }
    runs[run] = [start, ix.length - start]
  }
  return { verts: new Float32Array(v), index: new Uint32Array(ix), runs }
}

/** How far each of these runs from one picture to the next: the belt on the rail, and in the channel at the left and the right. */
export const beltRuns = (dx: number, dz: number): V3 => [dx, dz + dx, dz - dx]
/**
 * How well the coarse marks on it may be seen: not at all once one would come more than half its distance further, since it
 * would then seem to run backwards.
 */
export const marksSeen = (runs: V3): V3 => runs.map(mm => {
  const k = Math.min(1, Math.max(0, (0.46 - Math.abs(mm) / MARK) / 0.2))
  return k * k * (3 - 2 * k)
}) as V3
