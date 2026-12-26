import { at, machine, player, reported } from './helpers'
import { LEVER_OPEN_MS } from '../lever'

const band = (z: string) => reported({ z_power: { z }, m1_machine: { conditions: { plate_cleared: true } } })

describe('the lever and the spine', () => {
  it('swings the lever as the sensor says, amber while it is open', () => {
    const p = player(band('locked'))
    p.set(band('unlocked'), 0)
    const half = at(p, LEVER_OPEN_MS / 2).look
    expect(half.leverOpen).toBeGreaterThan(0.2)
    expect(half.leverOpen).toBeLessThan(0.8)
    expect(at(p, LEVER_OPEN_MS).look).toMatchObject({ leverOpen: 1, lights: { lever: { amount: 1 } } })
    expect(p.words).toBe('The lever at the back is open.')
    p.set(band('locked'), 2000 + LEVER_OPEN_MS)
    expect(at(p, 12000).look.leverOpen).toBe(0)
    expect(at(p, 12000).look.lights.lever).toBeUndefined()
  })

  it('asks the camera to come round while the lever swings, and lets it go back', () => {
    const p = player(band('locked'))
    expect(at(p, 0).look.watch).toBeNull()
    p.set(band('unlocked'), 0)
    expect(at(p, LEVER_OPEN_MS / 2).look.watch).toMatchObject({ amount: 1, closer: 1.55 })
    expect(at(p, LEVER_OPEN_MS).look.watch).toBeNull()
    p.reducedMotion = true
    p.set(band('locked'), 9000)
    expect(at(p, 9000).look.watch).toBeNull()
  })

  it('leaves them where last seen, in grey, when the sensor can’t say', () => {
    const p = player(band('unlocked'))
    p.set(band('reading'), 0)
    const look = at(p, 2000).look
    expect(look.leverOpen).toBe(1)
    expect(look.lights.lever!.colour[2]).toBeGreaterThan(look.lights.lever!.colour[0])
    expect(p.words).toContain('can’t say')
  })

  it('touches nothing on a printer without the sensor', () => {
    const look = at(player(reported({ m1_machine: { conditions: { plate_cleared: true } } })), 0).look
    expect(look).toMatchObject({ leverOpen: 0, spineFold: 0, lights: {} })
  })

  it('is at the end at once with less motion', () => {
    const p = player()
    p.reducedMotion = true
    p.set(machine({ spine: 'folded', lever: 'unknown' }), 0)
    expect(at(p, 0)).toMatchObject({ moving: false, look: { spineFold: 1, leverOpen: 1, headAside: 1, topAside: 1, spoolOff: 1, plateSeen: 0 } })
  })
})
