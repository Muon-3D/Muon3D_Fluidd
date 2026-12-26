import { at, machine, player, reported } from './helpers'
import { HOMED_MS, HOMING_AXIS_MS } from '../homing'

const none = { x: false, y: false, z: false }
const amounts = (look: ReturnType<typeof at>['look']) => ({ head: look.lights.head?.amount ?? 0, rail: look.lights.rail?.amount ?? 0, bed: look.lights.bed?.amount ?? 0 })

describe('homing', () => {
  it('lights the part of the axis the printer is homing, one after the other', () => {
    const report = (homing: 'x' | 'y' | 'z', homed: string) => reported({ toolhead: { homed_axes: homed } }, { homing })
    const p = player(reported({ toolhead: { homed_axes: '' } }))
    p.set(report('x', ''), 100)
    expect(at(p, 100 + HOMING_AXIS_MS)).toMatchObject({ clips: { homing: { state: 'x' } } })
    expect(amounts(at(p, 700).look)).toEqual({ head: 0.75, rail: 0, bed: 0 })
    expect(p.words).toBe('Homing the X axis.')
    p.set(report('y', 'x'), 1000)
    expect(amounts(at(p, 1700).look)).toEqual({ head: 0, rail: 0.8, bed: 0 })
    p.set(report('z', 'xy'), 2000)
    expect(amounts(at(p, 2700).look)).toEqual({ head: 0, rail: 0, bed: 0.7 })
  })

  it('answers once when all three are found, then goes dark', () => {
    const p = player(machine({ homed: none }))
    p.set(machine({ homing: 'z', homed: { x: true, y: true, z: false } }), 0)
    p.set(machine(), 1000)
    const middle = at(p, 1000 + HOMED_MS / 2)
    expect(middle.clips.homing.move).toBe('homed')
    expect(amounts(middle.look).head).toBeGreaterThan(0.3)
    expect(amounts(at(p, 1000 + HOMED_MS).look)).toEqual({ head: 0, rail: 0, bed: 0 })
    expect(p.words).toBe('Homing is done.')
  })

  it('doesn’t call a homing that was given up done', () => {
    const p = player(machine({ homed: none }))
    p.set(machine({ homing: 'x', homed: none }), 0)
    p.set(machine({ homed: none }), 1000)
    expect(at(p, 1100).clips.homing.move).toBe('rest')
    expect(p.words).toBe('Homing has stopped.')
  })

  it('says nothing and lights nothing for what isn’t known', () => {
    const p = player(machine({ homing: 'unknown', homed: none }))
    expect(at(p, 0).look.lights).toEqual({})
  })

  it('is there at once with less motion', () => {
    const p = player(machine({ homed: none }))
    p.reducedMotion = true
    p.set(machine({ homing: 'x', homed: none }), 0)
    expect(at(p, 0)).toMatchObject({ moving: false })
    expect(amounts(at(p, 0).look).head).toBe(0.75)
  })
})
