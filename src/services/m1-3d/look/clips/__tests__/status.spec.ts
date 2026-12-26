import { at, machine, player, reported } from './helpers'
import { HEAT_MS } from '../heat'
import { AMBER, RED } from '../look'

const temps = (nozzle: number, target: number, bed = 22) => reported({ extruder: { temperature: nozzle, target }, heater_bed: { temperature: bed, target: 0 }, m1_machine: { conditions: { plate_cleared: true } } })

describe('heat', () => {
  it('glows on the toolhead as it warms, and stays faintly while it is still hot', () => {
    const p = player(temps(22, 0))
    expect(at(p, 0).look.lights).toEqual({})
    p.set(temps(100, 220), 0)
    const warming = at(p, HEAT_MS).look.lights.head!.amount
    p.set(temps(220, 220), 3000)
    const hot = at(p, 3000 + HEAT_MS).look.lights.head!
    expect(hot.colour).toEqual(AMBER)
    expect(warming).toBeGreaterThan(0.2)
    expect(hot.amount).toBeCloseTo(0.5)
    p.set(temps(90, 0, 60), 6000)
    const cooling = at(p, 6000 + HEAT_MS).look.lights
    expect(cooling.head!.amount).toBeLessThan(hot.amount)
    expect(cooling.head!.amount).toBeGreaterThan(0)
    expect(cooling.glass!.amount).toBeGreaterThan(0.2)
  })
})

const fan = (speed: number, more: Record<string, unknown> = {}, ready = true) => reported({ fan: { speed }, m1_machine: { conditions: { plate_cleared: true }, ...more }, webhooks: { state: ready ? 'ready' : 'shutdown' } })

describe('the fans', () => {
  it('turns the head’s fan while it is reported on, faster when it is', () => {
    const p = player(fan(0))
    expect(at(p, 500)).toMatchObject({ looping: false, look: { headFan: 0 } })
    p.set(fan(0.3), 1000)
    const slow = at(p, 2000).look.headFan
    expect(at(p, 2000).looping).toBe(true)
    p.set(fan(1), 3000)
    expect(at(p, 4000).look.headFan).toBeGreaterThan(slow)
    expect(p.words).toBe('The part fan is on.')
  })

  it('turns the base’s fan while the printer cools down in a pause', () => {
    const p = player(fan(0, { cooling: true }))
    expect(at(p, 1000).look.baseFan).toBeGreaterThan(0)
  })

  it('stands, red on the head, when it has failed, and never turns on a stopped printer', () => {
    const p = player(fan(0.5))
    p.set(reported({ fan: { speed: 0 }, m1_machine: { conditions: { fan_fault: true, plate_cleared: true } } }), 0)
    expect(at(p, 1000)).toMatchObject({ looping: false, look: { headFan: 0, lights: { head: { colour: RED } } } })
    expect(at(player(fan(1, {}, false)), 1000)).toMatchObject({ looping: false, look: { headFan: 0 } })
  })

  it('doesn’t turn with less motion', () => {
    const p = player(fan(1))
    p.reducedMotion = true
    expect(at(p, 1000)).toMatchObject({ looping: false, look: { headFan: 0 } })
  })
})

describe('what the printer is doing', () => {
  const doing = (part: Parameters<typeof machine>[0]) => {
    const p = player()
    p.set(machine(part), 0)
    return p
  }

  it('shows a pause in amber at the knob, and why', () => {
    const p = doing({ activity: 'paused', pauseReason: 'filament_out' })
    expect(at(p, 2000).look).toMatchObject({ hold: false, lights: { knob: { colour: AMBER } } })
    expect(p.words).toBe('Paused: the filament has run out.')
  })

  it('holds the picture at once when the printer has stopped, and only then', () => {
    expect(at(player(), 0).look.hold).toBe(false)
    const p = doing({ activity: 'stopped' })
    expect(at(p, 1).look.hold).toBe(true)
    expect(at(p, 2000).look.pale).toBeCloseTo(0.45)
    expect(p.words).toBe('The printer has stopped.')
  })

  it('is pale and still without a connection, and comes back', () => {
    const p = doing({ activity: 'offline' })
    expect(at(p, 2000).look).toMatchObject({ hold: true, pale: 0.85 })
    p.set(machine(), 3000)
    expect(at(p, 4000).look).toMatchObject({ hold: false, pale: 0 })
    expect(p.words).toBe('The printer is connected again.')
  })

  it('breathes on the screen while it updates, and not with less motion', () => {
    const p = doing({ activity: 'updating' })
    const amounts = [1000, 1600, 2200].map(t => at(p, t).look.lights.screen!.amount)
    expect(new Set(amounts).size).toBeGreaterThan(1)
    expect(p.words).toBe('The printer is updating.')
    p.reducedMotion = true
    expect(at(p, 1000).look.lights.screen!.amount).toBe(at(p, 1600).look.lights.screen!.amount)
  })

  it.each([
    ['bed_power_fault', ['bed', 'glass'], 'Bed power cut'],
    ['hotend_failed', ['head'], ''],
    ['something_new', ['base', 'screen'], '']
  ])('points at the part a fault is about: %s', (code, parts, words) => {
    const p = player(machine())
    p.set(reported({ m1_machine: { faults: [code], conditions: { plate_cleared: true } } }), 0)
    const { lights } = at(p, 2000).look
    for (const part of parts) expect(lights[part as keyof typeof lights]!.colour).toEqual(RED)
    expect(p.words.length).toBeGreaterThan(10)
    if (words) expect(p.words).toContain(words)
    p.set(machine(), 3000)
    expect(at(p, 5000).look.lights).toEqual({})
  })
})
