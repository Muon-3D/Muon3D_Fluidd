import { ClipPlayer } from '../play'
import { plainLook, type Look } from '../look'
import type { MachineState } from '../state'
import { FITTED } from '../examples'
import { CONNECTOR_OFF_MS, CONNECTOR_ON_MS, connector } from '../connector'
import { FILAMENT_IN_MS, FILAMENT_OUT_MS, filament } from '../filament'

const start = (clip: typeof connector | typeof filament, first: Partial<MachineState> = {}) => {
  let machine: MachineState = { ...FITTED, ...first }
  const p = new ClipPlayer([clip])
  p.set(machine, 0)
  return {
    p,
    set: (part: Partial<MachineState>, now: number) => {
      machine = { ...machine, ...part }
      p.set(machine, now)
    },
    at: (now: number, look: Partial<Look> = {}) => p.frame(now, { ...plainLook(), ...look }),
    name: clip.name
  }
}

describe('the hose’s connector', () => {
  it('comes off and goes back on, by the names the page has for it', () => {
    const c = start(connector)
    expect(c.at(0).clips.toolhead).toEqual({ state: 'connected', move: null })
    c.set({ connector: 'off' }, 0)
    expect(c.at(100).clips.toolhead).toEqual({ state: 'disconnected', move: 'detach' })
    expect(c.at(CONNECTOR_OFF_MS).look.hoseOff).toBe(1)
    c.set({ connector: 'on' }, 5000)
    expect(c.at(5100).clips.toolhead.move).toBe('attach')
    expect(c.at(5000 + CONNECTOR_ON_MS).look.hoseOff).toBe(0)
    expect(c.p.words).toBe('The toolhead is connected.')
  })

  it('is loose and lit while its button is held, and goes on from there when it is pulled', () => {
    const c = start(connector)
    c.set({ connector: 'unlocking' }, 0)
    const held = c.at(1000)
    expect(held.look.hoseOff).toBeGreaterThan(0)
    expect(held.look.hoseOff).toBeLessThan(0.1)
    expect(held.look.lights.connector?.amount).toBeGreaterThan(0.2)
    // The button itself most of all.
    expect(held.look.lights.button?.amount).toBe(1)
    c.set({ connector: 'off' }, 1000)
    expect(c.at(1000).look.hoseOff).toBeCloseTo(held.look.hoseOff)
    c.set({ connector: 'on' }, 1200)
    expect(c.at(5000).look.lights).toEqual({})
  })

  it('has its tiny lamp on only while it is known to be plugged in, and the printer is there', () => {
    const lamp = (first: Parameters<typeof start>[1], ms = 5000) => start(connector, first).at(ms).look.plugged
    expect(lamp({ connector: 'on' })).toBe(1)
    for (const s of ['off', 'unknown', 'unsensed', 'unlocking'] as const) expect(lamp({ connector: s }), s).toBe(0)
    expect(lamp({ connector: 'on', activity: 'offline' })).toBe(0)
    // It comes on when the connector is in, not on its way there.
    const c = start(connector, { connector: 'off' })
    c.set({ connector: 'on' }, 0)
    expect(c.at(CONNECTOR_ON_MS - 200).look.plugged).toBe(0)
    expect(c.at(CONNECTOR_ON_MS).look.plugged).toBe(1)
  })

  it('stays where it was while the printer can’t say, and is not taken for unplugged without a sensor', () => {
    const c = start(connector, { connector: 'off' })
    c.set({ connector: 'unknown' }, 0)
    expect(c.at(5000).look.hoseOff).toBe(1)
    expect(c.at(5000).look.lights.connector?.amount).toBeGreaterThan(0)
    expect(start(connector, { connector: 'unsensed' }).at(0).look.hoseOff).toBe(0)
    expect(start(connector, { connector: 'unknown' }).at(0).look.hoseOff).toBe(0)
  })
})

describe('the filament', () => {
  it('goes in in its real order: off the spool’s edge, down to the hole, then up the hose', () => {
    const f = start(filament, { filament: 'empty' })
    expect(f.at(0).look).toMatchObject({ tail: 1, strand: 0, hoseFilled: 0 })
    f.set({ filament: 'loaded' }, 0)
    const steps = Array.from({ length: 27 }, (_, i) => f.at((i / 26) * FILAMENT_IN_MS).look)
    for (const l of steps) {
      if (l.strand > 0.1) expect(l.tail).toBe(0)
      if (l.hoseFilled > 0) expect(l.strand).toBeGreaterThan(0.9)
    }
    steps.slice(1).forEach((l, i) => expect(l.reel).toBeGreaterThanOrEqual(steps[i].reel))
    expect(steps[26]).toMatchObject({ tail: 0, strand: 1, hoseFilled: 1 })
    expect(f.p.words).toBe('Filament is loaded.')
  })

  it('comes out the same way back, and turns round in the middle', () => {
    const f = start(filament)
    f.set({ filament: 'empty' }, 0)
    const half = f.at(FILAMENT_OUT_MS / 2).look
    expect(half.hoseFilled).toBeLessThan(1)
    f.set({ filament: 'loaded' }, FILAMENT_OUT_MS / 2)
    expect(f.at(FILAMENT_OUT_MS / 2).look.strand).toBeCloseTo(half.strand)
    expect(f.at(9000).look).toMatchObject({ strand: 1, hoseFilled: 1 })
  })

  it('claims none without a sensor, neither a thread nor a loose end', () => {
    expect(start(filament, { filament: 'unsensed' }).at(0).look).toMatchObject({ strand: 0, tail: 0, hoseFilled: 0, strandDoubt: false })
  })

  it('shows "unknown" as a thread in doubt, unlike loaded and unlike empty', () => {
    const f = start(filament, { filament: 'unknown' })
    expect(f.at(0).look).toMatchObject({ strand: 1, strandDoubt: true, hoseFilled: 0, tail: 0 })
    f.set({ filament: 'loaded' }, 0)
    expect(f.at(9000).look).toMatchObject({ strand: 1, strandDoubt: false, hoseFilled: 1 })
    f.set({ filament: 'unknown' }, 9000)
    expect(f.at(18000).look).toMatchObject({ strandDoubt: true, hoseFilled: 0 })
    expect(f.p.words).toBe('The printer can’t tell whether filament is loaded.')
  })

  it('lights the hose only while filament moves in it: at rest it is all the way in, or out', () => {
    const f = start(filament, { filament: 'empty' })
    f.set({ filament: 'loaded' }, 0)
    const seen = Array.from({ length: 40 }, (_, i) => f.at(i * 100).look.hoseFilled)
    expect(seen.filter(v => v > 0 && v < 1).length).toBeGreaterThan(5)
    // Once through: it never goes back.
    seen.slice(1).forEach((v, i) => expect(v).toBeGreaterThanOrEqual(seen[i]))
    expect(f.at(60_000)).toMatchObject({ moving: false, look: { hoseFilled: 1 } })
  })

  it('draws none without the spool', () => {
    const f = start(filament)
    expect(f.at(0, { spool: false }).look).toMatchObject({ strand: 0, tail: 0, hoseFilled: 0 })
  })
})
