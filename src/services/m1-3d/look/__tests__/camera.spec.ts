import { boundsOf, camera } from '../camera'

const shot = (yaw: number, pitch: number, closer = 1) => ({ at: [0, -20, -30] as [number, number, number], yaw, pitch, dist: 900 / closer, scale: 1.1 * closer, x: 335, y: 281 })

describe('where a box is in the picture', () => {
  const [from, to] = [[-75, -137, -160], [75, -57, 184]] as Array<[number, number, number]>
  it.each([[0, 0.2], [-0.5, 0.43], [2.4, 0.9], [3.1, 0.05]])('holds every point of it, seen from %s and %s', (yaw, pitch) => {
    const { view } = camera(shot(yaw, pitch), 670, 562)
    const [x0, y0, x1, y1] = boundsOf(view, from, to, 670, 562)
    expect([x0, y0, x1, y1].every(Number.isInteger)).toBe(true)
    let outside = 0
    for (let i = 0; i < 11 ** 3; i++) {
      const p = [i % 11, Math.floor(i / 11) % 11, Math.floor(i / 121)].map((k, a) => from[a] + (to[a] - from[a]) * k / 10)
      const at = (row: number) => view[row] * p[0] + view[row + 4] * p[1] + view[row + 8] * p[2] + view[row + 12]
      const [x, y] = [(at(0) / at(3) * 0.5 + 0.5) * 670, (at(1) / at(3) * 0.5 + 0.5) * 562]
      if (x > 0 && x < 670 && y > 0 && y < 562 && !(x >= x0 && x <= x1 && y >= y0 && y <= y1)) outside++
    }
    expect(outside).toBe(0)
    // And not simply all of it.
    expect((x1 - x0) * (y1 - y0)).toBeLessThan(670 * 562 * 0.7)
  })

  it('is all of the picture when a corner of the box is behind the camera', () => {
    const { view } = camera({ ...shot(0, 0.2), dist: 60 }, 670, 562)
    expect(boundsOf(view, from, to, 670, 562)).toEqual([0, 0, 670, 562])
  })
})
