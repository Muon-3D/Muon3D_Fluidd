import { at, machine, player } from './helpers'
import { FALL_MS, LIES_MS, PLATE_OFF_WITH_PRINT_MS, PLATE_ON_MS, PLATE_ON_WITH_PRINT_MS } from '../plate'
import type { MachineState } from '../state'

const drawn = (p: ReturnType<typeof player>, from: number, ms: number) => Array.from({ length: 61 }, (_, i) => at(p, from + ms * i / 60).look)
/** A print there, taken off with the plate, which then comes back. */
const back = (part: MachineState['part']) => {
  const p = player(machine({ part, laid: true }))
  p.set(machine({ part, laid: true, plate: 'off' }), 0)
  const off = drawn(p, 0, PLATE_OFF_WITH_PRINT_MS)
  // The page has taken it for gone by now, unless a print is going on (live-sync.ts).
  p.set(machine({ part, laid: part === 'growing' }), 10_000)
  const { move } = at(p, 10_100).clips.plate
  return { move, off, on: drawn(p, 10_000, PLATE_ON_WITH_PRINT_MS) }
}

describe('the plate', () => {
  it('comes off together with a finished print, turned over', () => {
    const { off } = back('left')
    expect(off.slice(1).every(l => l.plateOver && l.partFallen === undefined)).toBe(true)
    // Neither is seen without the other.
    expect(off.every(l => Math.abs(l.partSeen - l.plateSeen) < 1e-9)).toBe(true)
    expect(off[60].plateOff).toBe(1)
    expect(off[60].plateSeen + off[60].partSeen).toBeCloseTo(0)
  })

  it('goes back without it: the print falls off first, and then the empty plate is put on', () => {
    for (const part of ['left', 'unsensed'] as const) {
      const { move, on } = back(part)
      expect(move).toBe('return-print')
      const falls = on.map(l => l.partFallen ?? 0)
      const first = falls.findIndex(f => f > 0)
      expect(first).toBeGreaterThan(5)
      expect(on.slice(5, first).every(l => l.partSeen > 0)).toBe(true)
      expect(falls.slice(first + 1).every((f, i) => f >= falls[first + i] || f === 0)).toBe(true)
      // It lies there, whole, for half a second and more; then it goes, before the plate is on, and doesn't come again.
      const step = PLATE_ON_WITH_PRINT_MS / 60
      const lying = on.filter(l => l.partFallen === 1 && l.partSeen === 1).length * step
      expect(lying).toBeGreaterThan(LIES_MS - 2 * step)
      expect(falls.filter(f => f > 0 && f < 1).length * step).toBeLessThan(FALL_MS + step)
      const gone = on.findIndex((l, i) => i > first && l.partSeen === 0)
      expect(on[gone].plateOff).toBeGreaterThan(0.1)
      expect(on.slice(gone).every(l => l.partSeen === 0 || l.plateOff === 0)).toBe(true)
    }
  })

  it('goes back with a print that isn’t finished: the printer waits for just that, and prints on', () => {
    const { off, on } = back('growing')
    expect([...off, ...on].every(l => !l.plateOver && l.partFallen === undefined)).toBe(true)
    expect(on[60]).toMatchObject({ plateOff: 0, partSeen: 1 })
  })

  it('goes on empty when nothing was on it', () => {
    const p = player(machine({ laid: false }))
    p.set(machine({ laid: false, plate: 'off' }), 0)
    p.set(machine({ laid: false }), 5000)
    expect(at(p, 5100).clips.plate.move).toBe('return-empty')
    expect(at(p, 5000 + PLATE_ON_MS / 2).look.plateOver).toBe(false)
  })

  it('back without the print, while nobody has told the printer that it is gone: the plate says so in grey', () => {
    const p = player(machine({ part: 'left', laid: true }))
    p.set(machine({ part: 'left', laid: true, plate: 'off' }), 0)
    p.set(machine({ part: 'left', laid: false }), 5000)
    const look = at(p, 20_000).look
    // As the page gives it: nothing is drawn on the plate any more.
    const empty = p.frame(20_000, { ...look, rings: [], lights: {}, partSeen: 0 }).look
    expect(empty.rings.length).toBeGreaterThan(8)
    expect(empty.lights.glass).toBeUndefined()
    expect(at(p, 20_000).clips.part.state).toBe('left')
  })
})
