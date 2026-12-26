import { Reel } from '../reel'
import { SPOOL } from '../look/rig'

/** Thirty pictures a second for so long; `used` as it is reported, once a second. */
function run (reel: Reel, from: number, seconds: number, used: (s: number) => number | null, printing = true, still = false) {
  const turns: Array<{ angle: number, moving: boolean }> = []
  for (let i = 0; i < seconds * 30; i++) turns.push(reel.turn(printing, used(Math.floor(i / 30)), still, from + i * 1000 / 30))
  return turns
}

describe('the spool', () => {
  it('turns by the filament the printer says it has used, smoothly, never back', () => {
    const turns = run(new Reel(), 0, 40, s => 1000 + Math.min(s, 30) * 5)
    // 150 mm off a winding of 80 mm.
    expect(turns[turns.length - 1].angle).toBeCloseTo(150 / SPOOL.wound, 1)
    turns.slice(1).forEach((t, i) => {
      expect(t.angle).toBeGreaterThanOrEqual(turns[i].angle)
      expect(t.angle - turns[i].angle).toBeLessThan(0.01)
    })
    // Slowly: about a minute and a half for once round.
    expect(turns[600].angle).toBeLessThan(1.3)
    // Nothing more is used: it comes to rest, and nothing has to be drawn for it.
    expect(turns[turns.length - 1].moving).toBe(false)
  })

  it('stands still while nothing is printed, in a pause and with less motion, and doesn’t catch up afterwards', () => {
    const reel = new Reel()
    const first = run(reel, 0, 5, s => s * 5).pop()!.angle
    for (const [printing, still] of [[false, false], [true, true]]) expect(run(reel, 5000, 5, s => 25 + s * 5, printing, still).every(t => !t.moving && Math.abs(t.angle - first) < 0.2)).toBe(true)
    const on = run(reel, 15_000, 1, () => 45)
    expect(on[on.length - 1].angle - first).toBeLessThan(0.2)
  })

  it('turns at a usual pace where the printer doesn’t say what it uses, and doesn’t race after a gap', () => {
    const quiet = run(new Reel(), 0, 20, () => null).pop()!.angle
    expect(quiet).toBeGreaterThan(0.7)
    expect(quiet).toBeLessThan(1.1)
    const reel = new Reel()
    reel.turn(true, 0, false, 0)
    const after = run(reel, 33, 3, () => 4000).pop()!.angle
    expect(after).toBeLessThan(0.95)
  })
})
