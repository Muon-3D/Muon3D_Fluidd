import { at, machine, player, reported } from './helpers'
import { LEFT_MS, CLEARED_MS } from '../part'
import { RUN_MS } from '../colour'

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
  it('runs the new one through the hose behind the old one, also in a print', () => {
    const p = player(machine({ activity: 'printing', part: 'growing', colour: 0xff0000 }))
    p.set(machine({ activity: 'printing', part: 'growing', colour: 0x0000ff }), 0)
    const half = at(p, RUN_MS / 2)
    expect(half.look.inkBefore).toEqual([1, 0, 0])
    expect(half.look.ink).toEqual([0, 0, 1])
    expect(half.look.inkAt).toBeCloseTo(0.5)
    expect(at(p, RUN_MS)).toMatchObject({ moving: false, look: { inkAt: 1, inkBefore: [0, 0, 1] } })
    expect(p.words).toContain('in another colour')
  })

  it('runs for a change of material alone, and not for the first thing recorded', () => {
    const p = player(machine({ colour: 'unknown', material: 'unknown' }))
    p.set(machine(), 0)
    expect(at(p, 100)).toMatchObject({ moving: false, look: { inkAt: 1 } })
    p.set(machine({ material: 'PETG' }), 1000)
    expect(at(p, 1000 + RUN_MS / 2).clips.colour.move).toBe('change')
    expect(p.words).toBe('The filament is now recorded as PETG.')
  })

  it('is there at once with less motion', () => {
    const p = player()
    p.reducedMotion = true
    p.set(machine({ colour: 0x0000ff }), 0)
    expect(at(p, 0)).toMatchObject({ moving: false, look: { ink: [0, 0, 1], inkAt: 1 } })
  })
})
