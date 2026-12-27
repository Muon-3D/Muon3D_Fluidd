import { at, machine, player, reported } from './helpers'
import { FLUSH_MS, FOLD_MS, foldPlan, LEVER_MS, LOCK_MS, UNFOLD_MS } from '../fold'
import type { Look } from '../look'
import { NOTHING_KNOWN, type MachineState } from '../state'

const none = { x: false, y: false, z: false }
/** Folded: as the printer has it then. Its connector has let go, the lever and the plate can't be read, nothing is homed. */
const folded = (more: Partial<MachineState> = {}) => machine({ spine: 'folded', lever: 'unknown', plate: 'unknown', homed: none, ...more })
/** When each thing begins, and when it has ended, ms; Infinity: never. */
function watch (from: Partial<MachineState>, to: MachineState, until = 18_000) {
  const p = player(machine(from))
  p.set(to, 0)
  const seen = Array.from({ length: until / 25 }, (_, i) => at(p, i * 25).look)
  const span = (value: (l: Look) => number) => {
    const moves = seen.map((l, i) => i > 0 && Math.abs(value(l) - value(seen[i - 1])) > 1e-6)
    return [moves.indexOf(true), moves.lastIndexOf(true)].map(i => i < 0 ? Infinity : i * 25)
  }
  return {
    p,
    last: seen[seen.length - 1],
    filament: span(l => l.strand + l.hoseFilled),
    spool: span(l => l.spoolOff),
    plate: span(l => l.plateOff),
    aside: span(l => l.headAside),
    lever: span(l => l.leverOpen),
    spine: span(l => l.spineFold)
  }
}

describe('folding the spine down', () => {
  it('takes off what is still on it, in the order the parts allow, and folds only then', () => {
    const s = watch({ laid: true }, folded({ laid: true }))
    const begins = [s.filament[0], s.spool[0], s.plate[0], s.aside[0], s.lever[0], s.spine[0]]
    expect(begins).toEqual([...begins].sort((a, b) => a - b))
    // Nothing is in its way any more when it begins: the plate, the spool and the toolhead are gone or aside.
    for (const [, end] of [s.spool, s.plate, s.aside]) expect(end).toBeLessThan(s.spine[0] + 300)
    expect(s.last).toMatchObject({ spineFold: 1, leverOpen: 1, spoolOff: 1, headAside: 1, topAside: 1, strand: 0, hoseFilled: 0 })
    // The plate lies beside the folded machine, with its print.
    expect(s.last).toMatchObject({ plateOff: 1, plateSeen: 1, partSeen: 1, plateOver: true })
    expect(s.p.words).toBe('The spine is folded down.')
  })

  it('has the lever up before anything of the spine moves', () => {
    const p = player()
    p.set(folded(), 0)
    for (let ms = 0; ms < 18_000; ms += 25) {
      const l = at(p, ms).look
      if (l.spineFold > 0) expect(l.leverOpen, `${ms}`).toBe(1)
    }
  })

  it('doesn’t take off twice what the printer had said to be gone', () => {
    const s = watch({ plate: 'off', filament: 'empty', lever: 'open' }, folded({ filament: 'empty' }))
    expect([s.filament, s.plate, s.lever]).toEqual([[Infinity, Infinity], [Infinity, Infinity], [Infinity, Infinity]])
    expect(s.spine[0]).toBeLessThan(watch({}, folded()).spine[0] - 3000)
    const plan = foldPlan(machine({ plate: 'off', filament: 'empty', lever: 'open' }))
    expect(plan.aside).toBe(plan.plate)
    // The toolhead is at the side before it begins; a lever that has yet to go up takes its time.
    expect(plan.spine).toBeGreaterThanOrEqual(plan.aside + 900)
    expect(foldPlan(machine()).spine - foldPlan(machine({ lever: 'open' })).spine).toBeGreaterThan(LEVER_MS - 200)
  })

  it('is simply there on a page that opens on a folded printer', () => {
    const p = player(folded())
    expect(at(p, 0)).toMatchObject({ moving: false, look: { spineFold: 1, leverOpen: 1, spoolOff: 1, headAside: 1, plateOff: 1 } })
    // The lever isn't in doubt then, and the plate's own word stays what the printer says of it.
    expect(at(p, 0).look.lights.lever).toBeUndefined()
    expect(at(p, 0).clips.plate.state).toBe('unknown')
  })
})

it('a stop in the middle of folding: nothing goes on, above all not the toolhead that had yet to go aside', () => {
  const plan = foldPlan(machine())
  for (const stop of [500, plan.aside - 100, plan.aside + 300, plan.spine + 500]) {
    const p = player()
    p.set(folded(), 0)
    const then = at(p, stop).look
    p.set(folded({ activity: 'stopped' }), stop)
    for (let ms = stop; ms < stop + 20_000; ms += 250) expect(at(p, ms).look, `stop at ${stop}, ${ms}`).toMatchObject({ headAside: then.headAside, topAside: then.topAside, spineFold: then.spineFold, plateOff: then.plateOff, spoolOff: then.spoolOff, leverOpen: then.leverOpen })
    // Running again, it goes on in the same order and comes to its end.
    p.set(folded(), stop + 20_000)
    expect(at(p, stop + 45_000)).toMatchObject({ moving: false, look: { spineFold: 1, headAside: 1, spoolOff: 1, plateOff: 1 } })
  }
})

it.each([
  ['the plate with its print', {}, { plate: 'off' }],
  ['the hose', {}, { connector: 'off' }],
  ['the spine, with everything on it', {}, { spine: 'folded', lever: 'unknown', plate: 'unknown' }],
  ['the filament coming in', { filament: 'empty', feed: 'loading' }, { filament: 'loaded', feed: 'loading' }],
  ['the part fan', { fan: 1 }, { fan: 1 }]
] as Array<[string, Partial<MachineState>, Partial<MachineState>]>)('%s: after a stop nothing of it moves while the printer is away or starts again', (_, before, after) => {
  const what = ['plateOff', 'partFallen', 'hoseOff', 'spineFold', 'headAside', 'topAside', 'leverOpen', 'spoolOff', 'strand', 'tail', 'headFan'] as const
  const seen = (p: ReturnType<typeof player>, ms: number) => { const { look } = at(p, ms); return what.map(k => Number(look[k] ?? 0)) }
  for (const stop of [300, 1200, 2600]) {
    const p = player(machine({ laid: true, ...before }))
    p.set(machine({ laid: true, ...after }), 0)
    p.set(machine({ laid: true, ...after, activity: 'stopped' }), stop)
    const then = seen(p, stop)
    const same = (from: number) => { for (let ms = from; ms < from + 9000; ms += 750) seen(p, ms).forEach((v, i) => expect(v, `${what[i]}, stop at ${stop}, ${ms}`).toBeCloseTo(then[i], 6)) }
    p.set({ ...NOTHING_KNOWN, activity: 'offline' }, 4000)
    same(4000)
    p.set(machine({ laid: true, ...after, activity: 'unknown' }), 14_000)
    same(14_000)
  }
})

describe('the toolhead beside the folded spine', () => {
  const flush = (p: ReturnType<typeof player>, ms: number) => at(p, ms).look.headFlush

  it('stays at the side while the hose is on it, and lies against the spine once that is unplugged, only after the spine lies', () => {
    const on = player()
    on.set(folded(), 0)
    expect(flush(on, 30_000)).toBe(0)
    const p = player(machine({ connector: 'off' }))
    p.set(folded({ connector: 'off' }), 0)
    for (let ms = 0; ms < 30_000; ms += 50) {
      const l = at(p, ms).look
      if (l.spineFold < 1) expect(l.headFlush, `${ms}`).toBe(0)
    }
    expect(at(p, 30_000)).toMatchObject({ moving: false, look: { spineFold: 1, headAside: 1, headFlush: 1 } })
    expect(at(p, 30_000).clips.flush.state).toBe('flush')
  })

  it('goes over and back as the hose is unplugged and plugged in', () => {
    const p = player(folded())
    p.set(folded({ connector: 'off' }), 0)
    expect(flush(p, FLUSH_MS / 2)).toBeCloseTo(0.5)
    expect(flush(p, FLUSH_MS)).toBe(1)
    p.set(folded({ connector: 'on' }), 5000)
    expect(flush(p, 5000 + FLUSH_MS)).toBe(0)
  })

  it('never goes there from a guess, and stays there while the printer looks again', () => {
    expect(flush(player(folded({ connector: 'unknown' })), 0)).toBe(0)
    const p = player(folded())
    p.set(folded({ connector: 'unknown' }), 0)
    expect(flush(p, 5000)).toBe(0)
    p.set(folded({ connector: 'off' }), 5000)
    p.set(folded({ connector: 'unknown' }), 9000)
    expect(flush(p, 15_000)).toBe(1)
  })

  it('is back at the side before the spine comes up', () => {
    const p = player(folded({ connector: 'off' }))
    expect(flush(p, 0)).toBe(1)
    p.set(machine({ connector: 'off', lever: 'open', homed: none }), 0)
    for (let ms = 0; ms < 8000; ms += 25) {
      const l = at(p, ms).look
      if (l.spineFold < 1) expect(l.headFlush, `${ms}`).toBe(0)
    }
    expect(at(p, 8000).look).toMatchObject({ spineFold: 0, headAside: 1, headFlush: 0 })
  })
})

describe('putting it up again', () => {
  const up = (more: Partial<MachineState> = {}) => machine({ lever: 'open', plate: 'unknown', homed: none, ...more })

  it('brings back only what the printer reports, and only once the spine is up', () => {
    const p = player(folded())
    p.set(up(), 0)
    expect(at(p, UNFOLD_MS / 2).look.spineFold).toBeGreaterThan(0.2)
    expect(at(p, UNFOLD_MS - 50).look).toMatchObject({ spoolOff: 1, plateOff: 1 })
    // The filament is reported all the while: it comes back, with its spool. The plate isn't, nor where the toolhead is.
    const stands = at(p, 12_000)
    expect(stands).toMatchObject({ moving: false, look: { spineFold: 0, spoolOff: 0, strand: 1, headAside: 1, topAside: 1, plateOff: 1 } })
    p.set(up({ plate: 'on' }), 12_000)
    expect(at(p, 20_000).look).toMatchObject({ plateSeen: 1, plateOff: 0 })
    // Homed, the toolhead is where the printer says.
    p.set(machine(), 20_000)
    expect(at(p, 25_000).look).toMatchObject({ headAside: 0, topAside: 0 })
  })

  it('never puts the plate onto a spine still on its way up', () => {
    const p = player(folded())
    p.set(up(), 0)
    p.set(up({ plate: 'on' }), 500)
    expect(at(p, UNFOLD_MS - 50).look.plateOff).toBe(1)
    expect(at(p, UNFOLD_MS + LOCK_MS + 4000).look.plateOff).toBe(0)
  })

  it('puts nothing onto it until it is locked, as a person does', () => {
    const p = player(folded())
    p.set(up(), 0)
    const locked = UNFOLD_MS + 1200
    p.set(up({ plate: 'on' }), 1500)
    expect(at(p, locked - 1).look).toMatchObject({ spoolOff: 1, plateOff: 1 })
    p.set(up({ plate: 'on', lever: 'closed' }), locked)
    for (let ms = locked; ms < locked + 9000; ms += 25) {
      const l = at(p, ms).look
      if (l.spoolOff < 1 || l.plateOff < 1) expect(l.leverOpen, `${ms}`).toBe(0)
    }
    expect(at(p, locked + 3200).look.spoolOff).toBeLessThan(1)
    expect(at(p, locked + 3200).look.plateOff).toBeLessThan(1)
    // Also when it is said to be up and locked at once.
    const q = player(folded())
    q.set(machine({ homed: none }), 0)
    for (let ms = 0; ms < 12_000; ms += 25) {
      const l = at(q, ms).look
      if (l.spoolOff < 1 || l.plateOff < 1) expect(l.leverOpen + l.spineFold, `${ms}`).toBe(0)
    }
    expect(at(q, 14_000)).toMatchObject({ moving: false, look: { spoolOff: 0, plateOff: 0 } })
  })

  it('but doesn’t hold a report back for more than about three seconds', () => {
    const p = player(folded())
    p.set(up(), 0)
    p.set(up({ plate: 'on' }), 1500)
    expect(at(p, UNFOLD_MS + LOCK_MS - 50).look).toMatchObject({ spoolOff: 1, plateOff: 1 })
    expect(at(p, UNFOLD_MS + LOCK_MS + 5000).look).toMatchObject({ spoolOff: 0, plateOff: 0 })
    // Long after, with the lever still open, a plate that is put on is shown at once.
    p.set(up({ plate: 'off' }), 20_000)
    p.set(up({ plate: 'on' }), 30_000)
    expect(at(p, 30_500).look.plateOff).toBeLessThan(1)
  })

  it('puts the lever down only once the spine has sunk into its seat, whatever is said first', () => {
    const p = player(folded())
    p.set(up({ lever: 'closed' }), 0)
    for (let ms = 0; ms < 12_000; ms += 25) {
      const l = at(p, ms).look
      if (l.spineFold > 0) expect(l.leverOpen, `${ms}`).toBe(1)
    }
    expect(at(p, 12_000).look.leverOpen).toBe(0)
  })

  it('leaves the spool away while no filament is reported', () => {
    const p = player(folded({ filament: 'empty' }))
    p.set(up({ filament: 'empty' }), 0)
    expect(at(p, 12_000).look).toMatchObject({ spoolOff: 1, tail: 1 })
    p.set(up({ filament: 'loaded' }), 12_000)
    expect(at(p, 20_000).look).toMatchObject({ spoolOff: 0, strand: 1 })
  })

  it('turns round when the printer says so in the middle of it', () => {
    const p = player(machine({ plate: 'off', filament: 'empty', lever: 'open' }))
    p.set(folded({ filament: 'empty' }), 0)
    const cut = foldPlan(machine({ plate: 'off', filament: 'empty', lever: 'open' })).spine + FOLD_MS / 2
    const there = at(p, cut).look.spineFold
    expect(there).toBeGreaterThan(0.3)
    p.set(up({ filament: 'empty' }), cut)
    expect(at(p, cut).look.spineFold).toBeCloseTo(there)
    expect(at(p, cut + UNFOLD_MS).look.spineFold).toBe(0)
  })
})

it('the printer’s own word for folded is a column that is absent', () => {
  expect(['locked', 'unlocked', 'absent', 'unknown'].map(z => reported({ z_power: { z } }).spine)).toEqual(['up', 'up', 'folded', 'unknown'])
})
