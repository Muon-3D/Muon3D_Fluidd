import { describe, expect, it } from 'vitest'
import { M1_CUTTER_OUTLINE, M1_NOTCH_OUTLINE } from '../m1-keep-out'
import { M1_FULL_HEIGHT_SHAPES, M1_KEEP_OUT_SHAPES, M1_NOTCH_Z, outlinePath } from '../notch-shape'
import { NOTCH_MARGIN_MM, noGoFromSettings, notchMatters, planMove, readNoGo, zNudgeRefusal, type Limits } from '../safe-move'

const LIMITS: Limits = { min: [0, 0, 0], max: [200, 200, 150] }
const m1 = readNoGo({}, M1_KEEP_OUT_SHAPES, M1_FULL_HEIGHT_SHAPES, M1_NOTCH_Z)
const IN_NOTCH = { x: 100, y: 10 }
const AWAY = { x: 20, y: 150 }

describe('the slicer notch geometry, as Control draws it (KAN-9225)', () => {
  it('draws the slicer outline points, one path vertex per vertex in order (to the path 0.1 mm rounding)', () => {
    const identity = (x: number, y: number) => ({ x, y })
    const pts = (d: string) => [...d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map(m => [Number(m[1]), Number(m[2])])
    for (const outline of [M1_NOTCH_OUTLINE, M1_CUTTER_OUTLINE]) {
      const drawn = pts(outlinePath(outline, identity))
      expect(drawn).toHaveLength(outline.length)
      drawn.forEach((p, i) => { expect(Math.abs(p[0] - outline[i][0])).toBeLessThanOrEqual(0.05 + 1e-9); expect(Math.abs(p[1] - outline[i][1])).toBeLessThanOrEqual(0.05 + 1e-9) })
    }
  })

  it('has the slicer\'s Z ceiling for the notch: Z 0..6 (STOCK_M1_REGIONS)', () => {
    expect(M1_NOTCH_Z).toBe(6)
  })

  it('reads an M1 as the notch (below Z 6) plus the full-height outcrop, with or without Klipper\'s rectangle', () => {
    for (const bedMesh of [{}, { no_go_region_1_min: [75, 0], no_go_region_1_max: [125, 34], no_go_traverse_z: 6 }]) {
      const noGo = noGoFromSettings({ bed_mesh: bedMesh }, true)
      expect(noGo).toMatchObject({ traverseZ: 6, shapes: [M1_NOTCH_OUTLINE], fullHeight: [M1_CUTTER_OUTLINE] })
    }
  })
})

describe('when the notch is shown: only when the plate is low enough to hit it, the same height the planner uses', () => {
  const clear = 6 + 0.1
  const shown = (z: number, head = AWAY, zHomed = true, margin = 0.1, xyHomed = true) => notchMatters(m1, { ...head, z }, zHomed, margin, xyHomed)

  it('is shown below the crossing height and hidden at and above it', () => {
    expect(shown(0)).toBe(true)
    expect(shown(0.4)).toBe(true)
    expect(shown(clear - 0.01)).toBe(true)
    expect(shown(clear)).toBe(false)
    expect(shown(clear + 10)).toBe(false)
  })

  it('flips at exactly the Z where planMove stops refusing a move onto the notch', () => {
    const from = (z: number) => ({ ...AWAY, z })
    for (const z of [0.4, 5.9, 6.05, clear - 0.001, clear, clear + 0.001, 20]) {
      const refused = !planMove(from(z), { ...IN_NOTCH, z }, m1, LIMITS, 0.1, true, true).ok
      // Moving onto the notch at the same height: refused exactly when the notch is shown.
      expect(refused).toBe(shown(z))
    }
  })

  it('is shown while the plate height is unknown, as the planner keeps off the notch then', () => {
    expect(shown(50, AWAY, false)).toBe(true)
    expect(shown(Number.NaN)).toBe(true)
    expect(notchMatters(m1, null, true)).toBe(true)
  })

  it('is shown when the printer does not say the notch height, or the notch could not be read', () => {
    expect(notchMatters({ ...m1!, traverseZ: Infinity }, { ...AWAY, z: 90 }, true)).toBe(true)
    expect(notchMatters('invalid', { ...AWAY, z: 90 }, true)).toBe(true)
    expect(notchMatters(null, { ...AWAY, z: 90 }, true)).toBe(true)
  })

  it('stays shown while a high head is over the notch, where lowering is refused', () => {
    expect(shown(30, IN_NOTCH)).toBe(true)
    expect(zNudgeRefusal({ ...IN_NOTCH, z: 30 }, -29, m1, 0.1)).not.toBe('')
    // Beside it, past the margin, it is hidden.
    expect(shown(30, { x: 100, y: 27.084 + NOTCH_MARGIN_MM + 1 })).toBe(false)
    // With X/Y not homed the head's place is unknown, so only its height decides.
    expect(shown(30, IN_NOTCH, true, 0.1, false)).toBe(false)
  })
})
