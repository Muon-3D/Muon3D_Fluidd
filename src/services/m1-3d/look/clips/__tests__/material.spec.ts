import { at, machine, player, reported } from './helpers'
import { LEFT_MS, CLEARED_MS } from '../part'
import { changeOf, RUN_MS, WHOLE_MS } from '../colour'
import { FILAMENT_IN_MS } from '../filament'
import { SPOOL_MS } from '../fold'
import type { MachineState } from '../state'

const clear = (plate_cleared: boolean | null) => reported({ print_stats: { state: 'complete' }, m1_machine: { conditions: { plate_cleared } } })

describe('a print left on the plate', () => {
  it('keeps the plate’s edge lit from the end of a print until it is confirmed clear', () => {
    const p = player(reported({ print_stats: { state: 'printing' } }))
    expect(at(p, 0).look.lights.glass).toBeUndefined()
    p.set(clear(false), 0)
    expect(at(p, LEFT_MS).look.lights.glass!.amount).toBeCloseTo(0.85)
    expect(p.words).toBe('A finished print is still on the plate.')
    p.set(clear(true), 5000)
    expect(at(p, 5000 + CLEARED_MS / 2).look.partSeen).toBeCloseTo(0.5)
    expect(at(p, 5000 + CLEARED_MS).look).toMatchObject({ partSeen: 0, lights: {} })
    expect(p.words).toBe('The plate is clear.')
  })

  it('says it isn’t known after a restart, with a broken ring, never "empty"', () => {
    const p = player(clear(false))
    p.set(clear(null), 0)
    const look = at(p, 2000).look
    expect(look.rings).toHaveLength(20)
    expect(look.partSeen).toBe(1)
    expect(p.words).toBe('The printer can’t say whether a print is still on the plate.')
  })

  it('asks nothing on a printer that has no such confirmation', () => {
    expect(at(player(reported({ m1_machine: { conditions: {} } })), 0).look.rings).toEqual([])
  })

  it('is asked about before anything has been heard too: a plate without a mark would look clear', () => {
    expect(at(player(reported({}, { arrived: false })), 0).look.rings).toHaveLength(20)
  })
})

describe('another colour or material', () => {
  const [red, blue] = [0xff0000, 0x0000ff]
  const whole = (more: Partial<MachineState> = {}) => {
    const p = player(machine({ colour: red }))
    p.set(machine({ colour: blue, change: 'whole', ...more }), 0)
    return Array.from({ length: 161 }, (_, i) => at(p, WHOLE_MS * i / 160).look)
  }

  it('is one sequence: the old filament out, its spool off, the new spool on, the new filament in', () => {
    const all = whole()
    const first = (what: (l: typeof all[0]) => boolean) => all.findIndex(what)
    const last = (what: (l: typeof all[0]) => boolean) => all.reduce((found, l, i) => what(l) ? i : found, -1)
    const [out, off, turned, on, into] = [first(l => l.strand === 0 && l.hoseFilled === 0), first(l => l.spoolOff > 0.98), first(l => l.ink[2] === 1), last(l => l.spoolOff > 0), last(l => l.strand === 0)]
    expect([out, off, turned, on]).toEqual([out, off, turned, on].sort((a, b) => a - b))
    expect(into).toBeGreaterThanOrEqual(on)
    expect(out).toBeGreaterThan(10)
    // The spool is of one colour as long as anybody sees it, and never hangs there half in and half out.
    for (const l of all) {
      if (l.spoolOff < 0.9) expect(l.ink).toEqual(l.inkBefore)
      if (l.spoolOff > 0) expect(l.strand + l.hoseFilled).toBe(0)
    }
    expect(all[160]).toMatchObject({ spoolOff: 0, strand: 1, hoseFilled: 1, ink: [0, 0, 1] })
  })

  it('asks the camera to come round for the spool, and lets it go back', () => {
    const all = whole()
    expect(all[0].watch).toBeNull()
    expect(all.find(l => l.spoolOff > 0.02)!.watch!.amount).toBeGreaterThan(0.9)
    expect(all[160].watch).toBeNull()
  })

  it('doesn’t claim a filament that nobody can vouch for', () => {
    for (const l of whole({ filament: 'unknown', change: 'spool' })) expect(l.hoseFilled).toBe(0)
    const p = player(machine({ colour: red, filament: 'unsensed' }))
    p.set(machine({ colour: blue, filament: 'unsensed', change: 'spool' }), 0)
    expect(at(p, SPOOL_MS / 2).look).toMatchObject({ strand: 0, tail: 0, hoseFilled: 0 })
  })

  it('waits with the new filament for its spool when the sensor tells of both at once', () => {
    const p = player(machine({ colour: red, filament: 'empty' }))
    p.set(machine({ colour: blue, change: 'spool' }), 0)
    for (let ms = 0; ms < SPOOL_MS; ms += 100) expect(at(p, ms).look.strand, `${ms}`).toBe(0)
    expect(at(p, SPOOL_MS + FILAMENT_IN_MS)).toMatchObject({ moving: false, look: { spoolOff: 0, strand: 1, hoseFilled: 1, ink: [0, 0, 1] } })
  })

  it('goes in at once when nothing was on record before: no spool is changed then, so there is none to wait for', () => {
    const p = player(machine({ colour: 'unknown', material: 'unknown', filament: 'empty' }))
    p.set(machine({ colour: blue, change: 'spool' }), 0)
    expect(at(p, FILAMENT_IN_MS / 2).look.strand).toBeGreaterThan(0.3)
    expect(at(p, FILAMENT_IN_MS)).toMatchObject({ moving: false, look: { spoolOff: 0, strand: 1, hoseFilled: 1, ink: [0, 0, 1] } })
  })

  it('in a print it only runs the new colour through: nobody should think the print has lost its filament', () => {
    const p = player(machine({ activity: 'printing', part: 'growing', colour: red }))
    p.set(machine({ activity: 'printing', part: 'growing', colour: blue, change: 'run' }), 0)
    const half = at(p, RUN_MS / 2)
    expect(half.look).toMatchObject({ inkBefore: [1, 0, 0], ink: [0, 0, 1], spoolOff: 0, strand: 1, hoseFilled: 1, watch: null })
    expect(half.look.inkAt).toBeCloseTo(0.5)
    expect(at(p, RUN_MS)).toMatchObject({ moving: false, look: { inkAt: 1, inkBefore: [0, 0, 1] } })
    expect(p.words).toContain('in another colour')
  })

  it('goes by what the printer has said of the filament', () => {
    const loaded = machine({ colour: red })
    const empty = machine({ colour: red, filament: 'empty' })
    expect(changeOf(loaded, machine({ colour: blue }), false)).toBe('whole')
    expect(changeOf(empty, machine({ colour: blue, filament: 'empty' }), true)).toBe('spool')
    expect(changeOf(empty, machine({ colour: blue }), true)).toBe('spool')
    // Loaded first, and only then recorded: the filament is in already.
    expect(changeOf(loaded, machine({ colour: blue }), true)).toBe('run')
    for (const activity of ['printing', 'paused', 'preparing'] as const) expect(changeOf(loaded, machine({ colour: blue, activity }), false)).toBe('run')
    // In a pause somebody may really be changing it; while it prints, nobody is.
    expect(changeOf(empty, machine({ colour: blue, filament: 'empty', activity: 'paused', part: 'growing' }), true)).toBe('spool')
    expect(changeOf(empty, machine({ colour: blue, filament: 'empty', activity: 'printing', part: 'growing' }), true)).toBe('run')
  })

  it('runs for a change of material alone, and not for the first thing recorded', () => {
    const p = player(machine({ colour: 'unknown', material: 'unknown' }))
    p.set(machine(), 0)
    expect(at(p, 100)).toMatchObject({ moving: false, look: { inkAt: 1 } })
    p.set(machine({ material: 'PETG', change: 'whole' }), 1000)
    expect(at(p, 1000 + RUN_MS / 2).clips.colour.move).toBe('change-whole')
    expect(p.words).toBe('The filament is now recorded as PETG.')
  })

  it('is there at once with less motion', () => {
    const p = player()
    p.reducedMotion = true
    p.set(machine({ colour: blue, change: 'whole' }), 0)
    expect(at(p, 0)).toMatchObject({ moving: false, look: { ink: [0, 0, 1], inkAt: 1, spoolOff: 0, strand: 1 } })
  })
})
