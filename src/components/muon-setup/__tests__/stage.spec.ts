import { describe, expect, it } from 'vitest'
import meta from '@/assets/setup/meta.json'
import { nextFilm, ringPath, screenMatrix, stageBox, travel, type View } from '../stage'

const views = Object.keys(meta.still) as View[]
const desktop = { width: 1440, height: 900, panel: 300 }
const phone = { width: 390, height: 844, panel: 430 }

describe('setup pictures', () => {
  it('preloads exactly the forward route and never reverses a film', () => {
    const films = views.map(v => nextFilm(v)).filter(Boolean)
    expect(films.sort()).toEqual(Object.keys(meta.film).filter(k => k !== 'wave').sort())
    for (const from of views) {
      for (const to of views) {
        const key = from === 'account' && to === 'ready' ? 'finish' : from + '-' + to
        expect(nextFilm(from, to)).toBe(key in meta.film ? key : null)
      }
    }
  })

  it('projects the centre and the mean of each pair of edges on every frame', () => {
    const frames = Object.values(meta.film).flatMap(f => f.quads)
    for (const quad of [...views.map(v => meta.still[v].quad), ...frames]) {
      const matrix = screenMatrix(quad)
      expect(matrix).toMatch(/^matrix\(/)
      const m = matrix.slice(7, -1).split(',').map(Number)
      for (const i of [0, 1]) {
        const [a, b, c, d] = quad.map(p => p[i] * 1600)
        expect(240 * (m[i] + m[2 + i]) + m[4 + i]).toBeCloseTo((a + b + c + d) / 4)
        expect(480 * m[i]).toBeCloseTo((b - a + c - d) / 2)
        expect(480 * m[2 + i]).toBeCloseTo((d - a + c - b) / 2)
      }
    }
  })

  it('lifts the pen at each occluded section of the line', () => {
    for (const key of ['wifi', 'region', 'join', 'joined'] as const) {
      const { hidden } = meta.still[key]
      const indices = Array.from({ length: 97 }, (_, i) => (24 + i) % 96)
      const commands = indices.flatMap((j, i) => hidden[j] ? [] : [i && !hidden[indices[i - 1]] ? 'L' : 'M'])
      expect(ringPath(key).match(/[ML]/g)).toEqual(commands)
    }
    expect(ringPath('find').match(/L/g)).toHaveLength(96)
  })

  it('fits the desktop bounds and caps enlargement', () => {
    const { size, x, y } = stageBox('find', desktop)
    expect(x + size / 2).toBeCloseTo(430)
    expect(y + size * 0.08).toBeCloseTo(84)
    expect(y + size * 0.92).toBeCloseTo(816)
    expect(stageBox('find', { ...desktop, width: 1920, height: 1200 }).size).toBeCloseTo(size * 1.25)
    expect(stageBox('pass', desktop)).toEqual({ x: -70, y: -45, size: 1000 })
    expect(stageBox('wifi', { ...desktop, ring: true }).size * 0.8).toBeCloseTo(710)
    expect(stageBox('ready', desktop).size * 0.7818).toBeCloseTo(536)
    expect(stageBox('ready', { ...desktop, light: true }).size * 0.7818).toBeCloseTo(490)
  })

  it('anchors closeups by screen diameter, allowing space for the knob', () => {
    const diameter = (v: View, layout: typeof desktop & { characters?: boolean }) => {
      const [a, b] = meta.still[v].quad
      return stageBox(v, layout).size * Math.hypot(a[0] - b[0], a[1] - b[1])
    }
    expect(diameter('code', { ...desktop, characters: true })).toBeCloseTo(400)
    expect(diameter('knob', desktop)).toBeCloseTo(370)
    expect(diameter('code', phone)).toBeCloseTo(390 * 0.56)
    expect(diameter('knob', phone)).toBeCloseTo(322 * 0.56)
    expect(diameter('code', { ...phone, panel: 600 })).toBeCloseTo(152 * 0.76)
  })

  it('uses the remaining space on portrait tablets and short phones', () => {
    expect(stageBox('pass', phone).size).toBeCloseTo(322 * 1.3)
    for (const width of [320, 340, 360, 900, 1024]) {
      const height = width < 900 ? 640 : 1200
      for (const view of views) {
        const box = stageBox(view, { width, height, panel: 450, ring: true })
        expect(box.size).toBeGreaterThan(0)
        expect(stageBox(view, { width, height, panel: height }).size).toBe(0)
      }
    }
  })

  it('tracks the baked curve and clamps both ends', () => {
    expect(travel(-1)).toBe(0)
    expect(travel(0.425)).toBeCloseTo(0.5, 4)
    expect(travel(1.1)).toBe(1)
  })
})

it('keeps the display and knob inside the small sideways picture regardless of text height', () => {
  const { quad, knob } = meta.still.knob
  for (const [width, height] of [[220, 195], [182, 160], [220, 128], [115, 160]]) {
    const { x, y, size } = stageBox('knob', { width, height, beside: true, panel: 500 })
    expect(size).toBeGreaterThan(0)
    for (const [a, b] of [...quad, knob]) {
      expect(x + a * size).toBeGreaterThan(0)
      expect(x + a * size).toBeLessThan(width)
      expect(y + b * size).toBeGreaterThan(0)
      expect(y + b * size).toBeLessThan(height)
    }
  }
})
