import { plainLook } from '../clips/look'
import { purge } from '../clips/purge'
import { FITTED } from '../clips/examples'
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

  it.each([...SIZES, [390, 844]])('comes close enough to the purge at the back corner to see its passes apart, all of it in the picture, at %i by %i', (w, h) => {
    const look = plainLook()
    purge.show({ near: 1 }, look, true, false, { ...FITTED, purgeCorner: true })
    const watch = look.watch!
    const all = corners({ plate: -65, spool: true, laid: false, unplugged: false, folded: false })
    const shot = fit(all, { ...VIEW, dist: 1100, yaw: watch.yaw!, pitch: watch.pitch! }, w, h, 0.93)
    shot.scale *= watch.closer!
    const q = project(camera(shot, w, h), watch.at!)
    shot.x += (w / 2 - q.x) * 0.7
    shot.y += (h / 2 - q.y) * 0.7
    const cam = camera(shot, w, h)
    const points: V3[] = [[36, -70, -89], [99, -70, -83], [36, -70, -83], [99, -70, -89]]
    for (const p of points) {
      const { x, y } = project(cam, p)
      expect(x).toBeGreaterThan(0)
      expect(x).toBeLessThan(w)
      expect(y).toBeGreaterThan(0)
      expect(y).toBeLessThan(h)
    }
    // One millimetre across the passes is a line of its own.
    const [near, far] = [project(cam, [67.5, -70, -89]), project(cam, [67.5, -70, -83])]
    expect(Math.hypot(near.x - far.x, near.y - far.y) / 6).toBeGreaterThan(Math.min(w, h) / 320)
  })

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
