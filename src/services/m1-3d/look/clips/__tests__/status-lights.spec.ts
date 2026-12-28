import { breathAt, FLASH, LIGHTS, lightsAt, lookAt, statusLight, type StatusLook } from '../status-lights'
import { EXAMPLES, exampleOf, lastOf, stateAt } from '../examples'

/** Every light of a strip in one colour: that colour; else the first one that differs fails the test. */
const colourOf = (look: StatusLook, seconds: number, moves = true) => {
  const strip = statusLight(look, seconds, 0, moves)
  expect(strip).toHaveLength(LIGHTS)
  for (const light of strip) expect(light).toEqual(strip[0])
  return strip[0].map(v => Number(v.toFixed(3)))
}
const reds = (look: StatusLook, progress: number) => statusLight(look, 1, progress).map(c => Number(c[0].toFixed(3)))

describe('the printer’s status lights, as its firmware works them out', () => {
  // Numbers from the firmware's own led_effect.py, run with the printer's settings: one breath, its start, quarter and half.
  it.each([
    ['ready', 5, [0.4, 0.3, 0.2], [0.454, 0.34, 0.227], [0.6, 0.45, 0.3]],
    ['info', 1.5, [0.4, 0.3, 0.2], [0.561, 0.421, 0.281], [1, 0.75, 0.5]],
    ['warning', 1.5, [0, 0, 0], [0.269, 0.175, 0], [1, 0.65, 0]],
    ['error', 0.5, [0, 0, 0], [0.269, 0, 0], [1, 0, 0]],
    ['complete', 2.5, [0.3, 0.5, 0.12], [0.381, 0.634, 0.152], [0.6, 1, 0.24]]
  ] as const)('%s breathes once in %s s', (look, every, start, quarter, half) => {
    const near = (at: number, colour: readonly number[]) => colourOf(look, at).forEach((v, i) => expect(v).toBeCloseTo(colour[i], 2))
    near(0, start)
    near(every / 4, quarter)
    near(every / 2, half)
    near(every, start)
  })

  it('stands still at its middle for somebody who wants less motion', () => {
    expect(colourOf('ready', 0, false)).toEqual([0.5, 0.375, 0.25])
    expect(colourOf('ready', 2.5, false)).toEqual([0.5, 0.375, 0.25])
    expect(breathAt(0, 5)).toBeCloseTo(0, 5)
    expect(breathAt(2.5, 5)).toBeCloseTo(1, 5)
  })

  it('grows a bar from both ends of the strip to its middle, with a brighter tip', () => {
    const bar = (look: StatusLook, progress: number, base: number, on: number, tip: number, full: number) => {
      const half = Array.from({ length: LIGHTS / 2 }, (_, i) => i < full ? on : i === full ? tip : base)
      expect(reds(look, progress)).toEqual([...half, ...half.slice().reverse()])
    }
    for (const [look, base, on, tip] of [['setup', 0.2, 0.4, 0.6], ['printing', 0.4, 0.8, 1]] as const) {
      expect(reds(look, 0)).toEqual(Array(LIGHTS).fill(base))
      bar(look, 1, base, on, tip, 0)
      bar(look, 40, base, on, tip, 7)
      bar(look, 100, base, on, tip, 19)
    }
  })
})

describe('the status lights of the preview’s stories', () => {
  it('flash as a part comes off, then show what was on record; the change is a soft one', () => {
    const { lights } = exampleOf('plate-mid-print')!
    expect([0, 300, 300 + FLASH * 1000, 3200, 3700, 9000].map(at => lookAt(lights!, at))).toEqual(['printing', 'connected', 'warning', 'connected', 'warning', 'warning'])
    const at = (ms: number) => lightsAt([{ at: 0, look: 'dark' }, { at: 1000, look: 'connected' }], ms).left![0][0]
    expect([999, 1000, 1125, 1250].map(ms => Number(at(ms).toFixed(2)))).toEqual([0, 0, 0.4, 0.8])
  })

  it('stay unknown where the printer says nothing, and come back afterwards', () => {
    const leds = (name: string, at: number) => stateAt(exampleOf(name)!, at).leds
    expect(leds('nothing', 1000)).toEqual({ left: null, right: null })
    for (const name of ['offline', 'restart']) {
      expect(leds(name, 100).left, name).toHaveLength(LIGHTS)
      expect(leds(name, 1000), name).toEqual({ left: null, right: null })
      expect(leds(name, 5000).left, name).toHaveLength(LIGHTS)
    }
  })

  it('are there in every other story, from its start, and in the order of time', () => {
    const none = EXAMPLES.filter(e => !e.lights).map(e => e.name)
    expect(none).toEqual(['leds', 'nothing'])
    for (const e of EXAMPLES) {
      const times = (e.lights ?? []).map(l => l.at)
      expect(times, e.name).toEqual([...times].sort((a, b) => a - b))
      if (times.length) expect(times[0], e.name).toBe(0)
    }
  })

  it('say with the machine what the machine says: red for a stop, a warning when the filament has run out', () => {
    const last = (name: string) => lookAt(exampleOf(name)!.lights!, lastOf(exampleOf(name)!))
    expect(['stopped', 'run-out', 'part', 'pause', 'grab', 'plate-with-print'].map(last)).toEqual(['error', 'warning', 'ready', 'printing', 'ready', 'ready'])
  })

  it('have one story with all eight, three seconds each', () => {
    const { lights } = exampleOf('status-lights')!
    expect(new Set(lights!.map(l => l.look))).toEqual(new Set(['ready', 'connected', 'setup', 'printing', 'info', 'warning', 'error', 'complete']))
    expect(lastOf(exampleOf('status-lights')!)).toBe(21000)
  })
})
