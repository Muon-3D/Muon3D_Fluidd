import { ClipPlayer, LEAST_MS, type Clip } from '../play'
import { plainLook, type Look } from '../look'
import { NOTHING_KNOWN, type MachineState } from '../state'
import { FITTED } from '../examples'
import { plate, PLATE_OFF_MS, PLATE_ON_MS, PLATE_ON_WITH_PRINT_MS } from '../plate'

const machine = (part: Partial<MachineState> = {}): MachineState => ({ ...FITTED, ...part })
const player = (clips: readonly Clip[] = [plate], first: MachineState = machine()) => {
  const p = new ClipPlayer(clips)
  p.set(first, 0)
  return p
}
const at = (p: ClipPlayer, now: number) => p.frame(now, plainLook())
const off = (p: ClipPlayer, now: number) => at(p, now).look.plateOff

describe('a clip', () => {
  it('shows the first state as it is, without a move', () => {
    const p = player([plate], machine({ plate: 'off' }))
    expect(at(p, 0)).toMatchObject({ moving: false, clips: { plate: { state: 'off', move: null } } })
    expect(off(p, 0)).toBe(1)
    expect(p.words).toBe('')
  })

  it('moves from one state to the next, softly, and then stands', () => {
    const p = player()
    p.set(machine({ plate: 'off' }), 1000)
    expect(at(p, 1000 + PLATE_OFF_MS / 2)).toMatchObject({ moving: true, clips: { plate: { state: 'off', move: 'remove' } } })
    expect(off(p, 1000 + PLATE_OFF_MS / 2)).toBeCloseTo(0.5)
    expect(off(p, 1000 + PLATE_OFF_MS * 0.05)).toBeLessThan(0.01)
    expect(at(p, 1000 + PLATE_OFF_MS)).toMatchObject({ moving: false, clips: { plate: { state: 'off', move: null } } })
    expect(off(p, 1000 + PLATE_OFF_MS)).toBe(1)
  })

  it('turns round where it is when a newer state cuts it short, in the time that is left', () => {
    const p = player()
    p.set(machine({ plate: 'off' }), 0)
    const cut = PLATE_OFF_MS * 0.6
    const there = off(p, cut)
    expect(there).toBeGreaterThan(0.5)
    p.set(machine(), cut)
    expect(off(p, cut)).toBeCloseTo(there)
    const steps = Array.from({ length: 40 }, (_, i) => off(p, cut + i * 30))
    steps.slice(1).forEach((v, i) => expect(v).toBeLessThanOrEqual(steps[i] + 1e-9))
    expect(at(p, cut + PLATE_ON_MS * there - 1).moving).toBe(true)
    expect(at(p, cut + PLATE_ON_MS * there + 1).moving).toBe(false)
  })

  it('takes a moment even for a short way, so it can be seen', () => {
    const p = player()
    p.set(machine({ plate: 'off' }), 0)
    p.set(machine(), 200)
    expect(at(p, 200 + LEAST_MS - 5).moving).toBe(true)
    expect(at(p, 200 + LEAST_MS + 5).moving).toBe(false)
  })

  it('is there at once for a person who asked for less motion, also when that is asked in the middle of it', () => {
    const p = player()
    p.set(machine({ plate: 'off' }), 0)
    p.reducedMotion = true
    expect(at(p, 100)).toMatchObject({ moving: false })
    expect(off(p, 100)).toBe(1)
    p.set(machine(), 200)
    expect(at(p, 200)).toMatchObject({ moving: false, clips: { plate: { state: 'on', move: null } } })
    expect(off(p, 200)).toBe(0)
  })

  it('starts nothing for a state that says the same', () => {
    const p = player()
    p.set(machine({ nozzle: { now: 200, target: 220 } }), 500)
    expect(at(p, 510)).toMatchObject({ moving: false, looping: false })
  })

  it('shows another machine as it is, without a move from the last one', () => {
    const p = player()
    p.forget()
    p.set(machine({ plate: 'off' }), 100)
    expect(at(p, 100)).toMatchObject({ moving: false, clips: { plate: { state: 'off', move: null } } })
  })

  it('stands still from a stop on, wherever it is, and goes on from there once the printer runs again', () => {
    const p = player()
    p.set(machine({ plate: 'off' }), 0)
    const there = off(p, 900)
    expect(there).toBeGreaterThan(0.05)
    p.set(machine({ plate: 'off', activity: 'stopped' }), 900)
    for (const now of [900, 1500, 60_000]) expect(off(p, now)).toBe(there)
    // And nothing is drawn for it.
    expect(at(p, 60_000)).toMatchObject({ moving: false, looping: false })
    p.set(machine({ plate: 'off' }), 60_000)
    expect(off(p, 60_000)).toBeCloseTo(there)
    expect(off(p, 60_300)).toBeGreaterThan(there)
    expect(at(p, 70_000)).toMatchObject({ moving: false, look: { plateOff: 1 } })
  })

  // Somebody presses stop and unplugs the printer, as the page tells them to; later its firmware starts again.
  it('stands still after a stop also while nothing is heard any more, until the printer says itself that it runs again', () => {
    const p = player()
    p.set(machine({ plate: 'off' }), 0)
    const there = off(p, 900)
    const still = (from: number, to: number) => {
      for (const now of [from, from + 400, to]) expect(off(p, now), `at ${now}`).toBeCloseTo(there, 9)
      expect(at(p, to)).toMatchObject({ moving: false, looping: false })
    }
    p.set(machine({ plate: 'off', activity: 'stopped' }), 900)
    p.set({ ...NOTHING_KNOWN, activity: 'offline' }, 5000)
    still(5000, 20_000)
    p.set({ ...NOTHING_KNOWN }, 20_000)
    still(20_000, 30_000)
    // Heard again, but it doesn't say yet what it is doing, nor whether its plate is on.
    p.set(machine({ plate: 'unknown', activity: 'unknown' }), 30_000)
    still(30_000, 40_000)
    p.set(machine({ plate: 'off' }), 40_000)
    expect(off(p, 40_000)).toBeCloseTo(there)
    expect(off(p, 40_300)).toBeGreaterThan(there)
    expect(at(p, 60_000)).toMatchObject({ moving: false, look: { plateOff: 1 } })
  })

  it('goes on at once after a lost connection without a stop, as before', () => {
    const p = player()
    p.set(machine({ plate: 'off' }), 0)
    p.set({ ...NOTHING_KNOWN, activity: 'offline' }, 900)
    expect(at(p, 900 + PLATE_OFF_MS)).toMatchObject({ moving: false, look: { plateOff: 1 } })
  })

  it('happens anew each time where it says so, and goes on by itself only while its state lasts', () => {
    const touch: Clip<number, { ring: number }> = {
      name: 'touch',
      of: m => m.touch?.no ?? 0,
      rest: () => ({ ring: 1 }),
      move: () => ({ name: 'pulse', ms: 600, from: { ring: 0 } }),
      loop: (no, ms) => no === 3 ? { ring: Math.sin(ms) } : null,
      show: ({ ring }, look: Look) => { look.nozzle = ring },
      word: no => String(no)
    }
    const p = player([touch])
    const seen = (now: number) => at(p, now).look.nozzle
    for (const no of [1, 2]) {
      p.set(machine({ touch: { x: 1, y: 1, z: 0, homing: false, no } }), no * 1000)
      expect(seen(no * 1000)).toBe(0)
      expect(seen(no * 1000 + 300)).toBeCloseTo(0.5)
      expect(seen(no * 1000 + 600)).toBe(1)
    }
    p.set(machine({ touch: { x: 1, y: 1, z: 0, homing: false, no: 3 } }), 5000)
    expect(at(p, 6000)).toMatchObject({ moving: false, looping: true })
    p.reducedMotion = true
    expect(at(p, 6100)).toMatchObject({ moving: false, looping: false })
  })
})

describe('the plate', () => {
  it('goes back slower with a print on it', () => {
    const p = player([plate], machine({ plate: 'off', part: 'left' }))
    p.set(machine({ plate: 'on', part: 'left' }), 0)
    expect(at(p, 10).clips.plate.move).toBe('return-print')
    expect(at(p, PLATE_ON_WITH_PRINT_MS - 5).moving).toBe(true)
    const q = player([plate], machine({ plate: 'off' }))
    q.set(machine(), 0)
    expect(at(q, 10).clips.plate.move).toBe('return-empty')
    expect(at(q, PLATE_ON_MS + 5).moving).toBe(false)
  })

  it('is paler while the printer can’t say, and stays where it was', () => {
    const on = player()
    on.set(machine({ plate: 'unknown' }), 0)
    const seen = at(on, 5000)
    expect(seen.clips.plate.state).toBe('unknown')
    expect(seen.look.plateOff).toBe(0)
    expect(seen.look.plateSeen).toBeGreaterThan(0.2)
    expect(seen.look.plateSeen).toBeLessThan(0.7)
    const gone = player([plate], machine({ plate: 'off' }))
    gone.set(machine({ plate: 'unknown' }), 0)
    expect(off(gone, 5000)).toBe(1)
  })

  it('is never taken for off from nothing, and says what changed in words', () => {
    const p = player([plate], { ...NOTHING_KNOWN })
    expect(off(p, 0)).toBe(0)
    p.set(machine({ plate: 'off' }), 100)
    expect(p.words).toBe('The build plate is off.')
    p.set(machine(), 200)
    expect(p.words).toBe('The build plate is on.')
  })
})
