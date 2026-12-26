import { camera, fit, project } from '../camera'
import { connectors } from '../fittings'
import { corners, LYING } from '../framing'
import { at, GLASS, hosePath, plugAt, rootAt, type V3 } from '../rig'

/** The stage's sizes: a wide page, the preview, a phone. */
const SIZES = [[1180, 620], [620, 525], [358, 340], [340, 420]]
const VIEW = { at: [0, -30, 0] as V3, yaw: -0.42, pitch: 0.46, dist: 1500 }

describe('what the stage shows', () => {
  const both = connectors()
  const ends = ([[both.head, plugAt(0, 0, 1)], [both.root, rootAt(1)]] as const).flatMap(([[from, count], m]) => Array.from(both.index.slice(from, from + count), v => at(m, Array.from(both.verts.subarray(v * 10, v * 10 + 3)) as V3)))
  const plate = [-GLASS.x, GLASS.x].flatMap(x => [-GLASS.z, GLASS.z].map(z => at(LYING, [x, 0, z])))
  const hose = (off: number) => hosePath(0, 0, 48, off).flatMap(([x, y, z]): V3[] => [[x - 10, y, z], [x + 10, y, z], [x, y, z + 10]])

  it.each(SIZES)('has all of it in the picture, whatever lies beside the machine, at %i by %i', (w, h) => {
    for (const [laid, unplugged] of [[false, false], [true, false], [false, true], [true, true]]) {
      const shot = fit(corners({ plate: 0, spool: true, laid, unplugged, folded: false }), VIEW, w, h, 0.93)
      const cam = camera(shot, w, h)
      for (const p of [...hose(unplugged ? 1 : 0), ...(unplugged ? ends : []), ...(laid ? plate : [])]) {
        const { x, y } = project(cam, p)
        expect(x, `${laid} ${unplugged} ${p.map(Math.round)}`).toBeGreaterThan(0)
        expect(x).toBeLessThan(w)
        expect(y).toBeGreaterThan(0)
        expect(y, `${laid} ${unplugged} ${p.map(Math.round)}`).toBeLessThan(h)
      }
    }
  })
})
