import { describe, expect, it } from 'vitest'
import { plateTopAt } from '../../klipper-map'
import { RESTING } from '../../pose'
import { fit } from '../camera'
import { corners, DIST, HOME, HOME_PRINT } from '../framing'
import { STILL_HEIGHT } from '../still'

describe('the still picture is as large as the live view it stands in for', () => {
  const live = (home: typeof HOME, w: number, h: number) =>
    fit(corners({ plate: plateTopAt(RESTING.z), spool: true, laid: false, unplugged: false, folded: false }), { at: [0, -30, 0], ...home, dist: DIST }, w, h, 0.93)

  // The picture's own size (tools/m1-stage-stills.mjs), then stages from a phone's to a wide one.
  for (const [name, home] of [['idle', HOME], ['print', HOME_PRINT]] as const) {
    it(name, () => {
      const [W, H] = [1340, 563]
      const taken = live(home, W, H)
      for (const [w, h] of [[670, 563], [900, 420], [374, 300], [300, 300], [300, 420], [560, 300]]) {
        const high = Math.min(h, w * STILL_HEIGHT[name])
        const by = high / H
        // It covers the stage from side to side.
        expect(W * by).toBeGreaterThanOrEqual(w)
        const there = live(home, w, h)
        expect(taken.scale * by / there.scale).toBeCloseTo(1, 2)
        // And in the same place: the picture's middle on the stage's.
        expect(w / 2 + (taken.x - W / 2) * by).toBeCloseTo(there.x, 0)
        expect(h / 2 + (taken.y - H / 2) * by).toBeCloseTo(there.y, 0)
      }
    })
  }
})
