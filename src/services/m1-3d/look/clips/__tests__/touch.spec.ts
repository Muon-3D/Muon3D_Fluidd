import { at, machine, player, reported } from './helpers'
import { TOUCH_MS } from '../touch'

const touched = (no: number) => machine({ touch: { x: 100, y: 90, z: 0.01, no, homing: true } })

describe('a touch of the plate', () => {
  it('runs a ring out from where the printer says it touched', () => {
    const printer = { m1_machine: { conditions: { plate_cleared: true } } }
    const p = player(reported(printer))
    p.set(reported(printer, { touches: [{ x: 40, y: 60, z: 0.02, homing: true }] }), 100)
    const early = at(p, 100 + TOUCH_MS * 0.3).look.rings
    const late = at(p, 100 + TOUCH_MS * 0.7).look.rings
    expect(early[0]).toMatchObject({ x: 40, y: 60, fill: 0.3 })
    expect(late[0].size).toBeGreaterThan(early[0].size)
    expect(late[0].amount).toBeLessThan(early[0].amount)
    expect(at(p, 100 + TOUCH_MS)).toMatchObject({ moving: false, look: { rings: [] } })
    expect(p.words).toBe('The nozzle is touching the plate to find its height.')
  })

  it('happens again for a second touch of the same place', () => {
    const p = player()
    p.set(touched(1), 0)
    p.set(touched(2), 2000)
    expect(at(p, 2000 + TOUCH_MS / 2)).toMatchObject({ moving: true, clips: { touch: { move: 'touch' } } })
  })

  it('draws nothing for a touch from before the page, or with less motion', () => {
    expect(at(player(touched(3)), 10).look.rings).toEqual([])
    const p = player()
    p.reducedMotion = true
    p.set(touched(1), 0)
    expect(at(p, 1)).toMatchObject({ moving: false, look: { rings: [] } })
  })
})
