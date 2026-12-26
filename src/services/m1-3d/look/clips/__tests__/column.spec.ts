import { at, machine, player, reported } from './helpers'
import { LEVER_OPEN_MS } from '../lever'
import { SPINE_IN_MS, SPINE_OUT_MS } from '../spine'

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

  it('asks the camera to ease back while the spine is lifted out', () => {
    const p = player(band('locked'))
    p.set(band('absent'), 0)
    expect(at(p, SPINE_OUT_MS / 2).look.watch).toMatchObject({ amount: 1, keep: [[0, 290, -140]] })
    expect(at(p, SPINE_OUT_MS).look.watch).toBeNull()
  })

  it('opens the lever before the spine lifts, and closes it after the spine is home', () => {
    const p = player(band('locked'))
    p.set(band('absent'), 0)
    const early = at(p, SPINE_OUT_MS * 0.26).look
    expect(early.spineOut).toBe(0)
    expect(early.leverOpen).toBeGreaterThan(0.3)
    expect(at(p, SPINE_OUT_MS).look).toMatchObject({ spineOut: 1, leverOpen: 1, strand: 0 })
    expect(p.words).toBe('The spine is out of the base.')
    p.set(band('locked'), 5000)
    expect(at(p, 5000 + SPINE_IN_MS * 0.5).look.leverOpen).toBe(1)
    expect(at(p, 5000 + SPINE_IN_MS)).toMatchObject({ moving: false, look: { spineOut: 0, leverOpen: 0 } })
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
    expect(look).toMatchObject({ leverOpen: 0, spineOut: 0, lights: {} })
  })

  it('is at the end at once with less motion', () => {
    const p = player()
    p.reducedMotion = true
    p.set(machine({ spine: 'out', lever: 'unknown' }), 0)
    expect(at(p, 0)).toMatchObject({ moving: false, look: { spineOut: 1 } })
  })
})
