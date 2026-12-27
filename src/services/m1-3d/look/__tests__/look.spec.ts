import { breath, BREATH_MS, edgeLight, nozzleGlow, plateWarmth, warming } from '../warmth'
import { camera, fit, project, sight } from '../camera'
import { along, type V3 } from '../rig'
import { outerLines, upTo } from '../thin'
import { softChoice, workerDraws } from '../choice'
import { restAfter } from '../pace'

describe('what is shown of heat', () => {
  it('shows nothing that was not reported', () => {
    for (const v of [null, undefined, 0, Number.NaN, 21, 44]) expect(nozzleGlow(v)).toBe(0)
    for (const v of [null, undefined, 0, Number.NaN, 25]) expect(plateWarmth(v)).toBe(0)
    expect(edgeLight(0, false, 1, false)).toEqual([0, 0, 0])
  })
  it('glows more the hotter it is', () => {
    const glow = [60, 120, 180, 220].map(nozzleGlow)
    expect([...glow].sort((a, b) => a - b)).toEqual(glow)
    expect(nozzleGlow(230)).toBe(1)
  })
  it('breathes only on the way to a target', () => {
    expect(warming(41, 60)).toBe(true)
    expect(warming(59, 60)).toBe(false)
    expect(warming(41, 0)).toBe(false)
    expect(breath(0)).toBe(0)
    expect(breath(BREATH_MS / 2)).toBeCloseTo(1)
    expect(edgeLight(0.5, false, 0, false)).toEqual(edgeLight(0.5, false, 1, false))
  })
})

describe('its camera', () => {
  const look = { at: [0, -30, 0] as V3, yaw: -0.6, pitch: 0.3, dist: 1100 }
  const box: V3[] = [[-100, -157, -100], [100, 100, 100], [100, -157, 100], [-100, 100, 0]]
  it('fits what it is given into the stage', () => {
    const shot = fit(box, look, 670, 560, 0.9)
    const cam = camera(shot, 670, 560)
    for (const p of box) {
      const q = project(cam, p)
      expect(q.x).toBeGreaterThan(0)
      expect(q.x).toBeLessThan(670)
      expect(q.y).toBeGreaterThan(0)
      expect(q.y).toBeLessThan(560)
    }
  })
  it('sees through a point of the stage what is drawn there', () => {
    const cam = camera(fit(box, look, 670, 560, 0.9), 670, 560)
    const p: V3 = [40, -70, 25]
    const q = project(cam, p)
    const { from, dir } = sight(cam, q.x, q.y)
    const met = along(from, dir, (p[1] - from[1]) / dir[1])
    met.forEach((v, i) => expect(v).toBeCloseTo(p[i], 2))
  })
})

describe('a big print', () => {
  it('keeps the walls and drops the filling they hide', () => {
    const lines: number[] = []
    for (let z = 1; z <= 20; z++) {
      for (const [a, b, c, d] of [[0, 0, 20, 0], [20, 0, 20, 20], [20, 20, 0, 20], [0, 20, 0, 0]]) lines.push(a, b, z, c, d, z)
      const solid = z < 3 || z > 18
      for (let y = 1; y < 20; y += solid ? 0.5 : 5) lines.push(1, y, z, 19, y, z)
    }
    const thin = outerLines(new Float32Array(lines))
    const kept = thin.positions.length / 6
    expect(kept).toBeLessThan(lines.length / 6)
    // Every wall is there: four a layer.
    let walls = 0
    for (let i = 0; i < kept; i++) if ([0, 20].includes(thin.positions[i * 6]) && [0, 20].includes(thin.positions[i * 6 + 1])) walls++
    expect(walls).toBe(80)
    expect(upTo(thin.before, 0)).toBe(0)
    expect(upTo(thin.before, lines.length / 6)).toBe(kept)
    expect(upTo(thin.before, 40)).toBeLessThanOrEqual(40)
  })
})

describe('who draws', () => {
  const transfer = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, 'transferControlToOffscreen')
  const browser = (vendor: string, canvas = true) => {
    vi.stubGlobal('OffscreenCanvas', canvas ? class {} : undefined)
    if (canvas) Object.defineProperty(HTMLCanvasElement.prototype, 'transferControlToOffscreen', { configurable: true, value: () => ({}) })
    vi.spyOn(navigator, 'vendor', 'get').mockReturnValue(vendor)
  }
  afterEach(() => {
    localStorage.clear()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    if (transfer) Object.defineProperty(HTMLCanvasElement.prototype, 'transferControlToOffscreen', transfer)
    else delete (HTMLCanvasElement.prototype as Partial<HTMLCanvasElement>).transferControlToOffscreen
  })

  it('is a worker, but not in Safari, nor in a browser whose workers have no canvas', () => {
    browser('Google Inc.')
    expect(workerDraws()).toBe(true)
    browser('Apple Computer, Inc.')
    expect(workerDraws()).toBe(false)
  })

  it('is the page where workers have no canvas', () => {
    browser('Google Inc.', false)
    expect(workerDraws()).toBe(false)
  })

  it('can be chosen by hand, for measuring', () => {
    browser('Google Inc.')
    localStorage.setItem('m1worker', '0')
    expect(workerDraws()).toBe(false)
    expect(softChoice()).toBeNull()
    localStorage.setItem('m1soft', '1')
    expect(softChoice()).toBe(true)
  })
})

describe('the rest between two pieces of drawing, without a graphics chip', () => {
  it('leaves the page more of the time the slower the computer is', () => {
    const left = (ms: number) => restAfter(ms) / (ms + restAfter(ms))
    // Never less than 60 %: a computer with two or four cores has nothing else to give.
    for (const ms of [5, 10, 20, 40, 60, 90]) expect(left(ms)).toBeCloseTo(0.6)
    expect(left(300)).toBeCloseTo(2 / 3)
    for (const ms of [5, 20, 40, 80, 160]) expect(left(ms * 2)).toBeGreaterThanOrEqual(left(ms) - 1e-9)
  })

  it('still shows about 16 pictures a second where one takes 25 ms, and about 4 where it takes 100', () => {
    const perSecond = (ms: number) => 1000 / (ms + restAfter(ms))
    expect(perSecond(25)).toBeCloseTo(16)
    expect(perSecond(100)).toBeGreaterThan(3.7)
  })
})
