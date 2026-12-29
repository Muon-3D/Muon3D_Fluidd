import { NOTHING_KNOWN } from '../state'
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

  it('says that the printer cools down in a pause, and draws nothing for it: the base’s fan lies under foam', () => {
    const p = player(fan(0))
    p.set(fan(0, { cooling: true }), 0)
    expect(at(p, 1000)).toMatchObject({ looping: false, clips: { fans: { state: 'on' } } })
    expect(p.words).toBe('The printer is cooling down.')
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
    expect(at(p, 2000).look).toMatchObject({ hold: true, pale: 0.6 })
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
    expect(at(p, 9000).look.lights).toEqual({})
  })
})

describe('what nobody can say', () => {
  const hot = { nozzle: { now: 220, target: 220 }, bed: { now: 60, target: 60 } }
  const cold = { nozzle: { now: 24, target: 0 }, bed: { now: 23, target: 0 } }

  it('is never cold: hot, then not known, then hot again', () => {
    const p = player(machine(hot))
    const was = at(p, 5000).look
    p.set(machine({ nozzle: 'unknown', bed: 'unknown' }), 5000)
    const said = p.words
    const now = at(p, 9000)
    // As strong as it was, and to be told from it: greyish, and duller.
    expect(now.look.lights.head!.amount).toBeGreaterThanOrEqual(was.lights.head!.amount)
    expect(now.look.lights.glass!.amount).toBeGreaterThanOrEqual(was.lights.glass!.amount)
    expect(now.look.lights.head!.colour).not.toEqual(was.lights.head!.colour)
    expect(now.clips.heat.state).toBe('unknown')
    expect(now.moving).toBe(false)
    expect(p.words).toBe(said)
    p.set(machine(hot), 9000)
    expect(at(p, 14_000).look.lights.head).toEqual(was.lights.head)
    expect(at(p, 14_000).clips.heat.state).toBe('hot')
    expect(p.words).toBe(said)
  })

  it('is not cold from the start either', () => {
    const p = player(machine({ nozzle: 'unknown', bed: 'unknown' }))
    const { look, clips } = at(p, 5000)
    expect(clips.heat.state).toBe('unknown')
    const plain = at(player(machine(cold)), 5000)
    expect(plain.clips.heat.state).toBe('cold')
    expect(look.lights.head).not.toEqual(plain.look.lights.head)
    expect(look.lights.glass).not.toEqual(plain.look.lights.glass)
    // Found cold after that: nobody saw it hot, so nothing has cooled.
    p.set(machine(cold), 5000)
    expect(p.words).not.toContain('cooled')
  })

  it('one temperature alone that isn’t known says so, whatever the other is', () => {
    expect(at(player(machine({ ...cold, nozzle: 'unknown' })), 0).clips.heat.state).toBe('unknown')
    expect(at(player(machine({ ...hot, bed: 'unknown' })), 0).clips.heat.state).toBe('unknown')
  })

  it('a fan nobody can speak for is not said to be off, and doesn’t turn', () => {
    const p = player(machine({ fan: 0.8 }))
    p.set(machine({ fan: 'unknown' }), 1000)
    expect(p.words).not.toContain('off')
    const { look, clips } = at(p, 5000)
    expect(clips.fans.state).toBe('unknown')
    expect(look.headFan).toBe(0)
    expect(look.lights.head).toBeDefined()
    p.set(machine({ fan: 0 }), 5000)
    expect(p.words).not.toContain('off')
  })

  it.each(['offline', 'unknown'] as const)('nothing is heard any more (%s): everything stays as it was seen last, pale, and nothing is called over', activity => {
    const before = machine({ ...hot, fan: 0.8, fanFault: true, faults: ['fan_fault'], part: 'left', homing: 'y', homed: { x: true, y: false, z: false }, plate: 'off', lever: 'open' })
    const p = player(before)
    const was = at(p, 5000)
    p.set({ ...NOTHING_KNOWN, activity }, 5000)
    const now = at(p, 9000)
    for (const key of ['head', 'glass', 'rail', 'lever'] as const) expect(now.look.lights[key], key).toEqual(was.look.lights[key])
    expect(now.look).toMatchObject({ plateOff: 1, leverOpen: 1, hold: true })
    expect(now.look.pale).toBeGreaterThan(0.3)
    expect(p.words).toBe(activity === 'offline' ? 'No connection to the printer.' : 'Waiting for the printer to report.')
    // Shown as it was, but not called so.
    for (const [name, { state }] of Object.entries(now.clips)) expect(state, name).toBe(name === 'activity' ? activity : 'unknown')
    // Heard again, and everything is as it was: nothing plays but the printer's return.
    p.set(before, 9000)
    expect(at(p, 9100).clips.heat).toEqual({ state: 'hot', move: null })
    expect(at(p, 9100).clips.fault).toEqual({ state: 'fan_fault', move: null })
  })

  it('what has changed meanwhile plays once it is heard', () => {
    const p = player(machine({ plate: 'on' }))
    p.set({ ...NOTHING_KNOWN, activity: 'offline' }, 0)
    p.set(machine({ plate: 'off' }), 8000)
    expect(at(p, 8300).clips.plate).toEqual({ state: 'off', move: 'remove' })
  })

  it('from the very start is told from everything known: grey, dashed, pale', () => {
    const { look, clips } = at(player({ ...NOTHING_KNOWN }), 0)
    for (const { state } of Object.values(clips)) expect(state).toBe('unknown')
    expect(look.pale).toBeGreaterThan(0.3)
    expect(look.strandDoubt).toBe(true)
    // A plate without its broken ring would look clear.
    expect(look.rings.length).toBeGreaterThan(10)
    for (const part of ['head', 'glass', 'lever', 'spine', 'connector'] as const) expect(look.lights[part], part).toBeDefined()
  })
})

it('never calls a cooling nozzle cold when its glow rounds to zero', () => {
  const p = player(temps(51, 0))
  expect(at(p, 0).clips.heat.state).toBe('cooling')
  p.set(reported({ readingsStale: true }), 100)
  expect(at(p, 900).clips.heat.state).toBe('unknown')
})

it('shows a removed plate without an unknown sensor or a bed glow', () => {
  for (const m of [temps(24, 0, -25), reported({ m1_machine: { conditions: { plate: 'absent' } }, heater_bed: { temperature: 70, target: 100 } })]) {
    expect(m.plate).toBe('off')
    const frame = at(player(m), 0)
    expect(frame.clips.heat.state).toBe('cold')
    expect(frame.look.lights.glass).toBeUndefined()
  }
})

it('does not announce that a hot plate has cooled just because it was removed', () => {
  const p = player(temps(24, 0, 70))
  p.set(temps(24, 0, -25), 100)
  expect(p.words).toBe('The build plate is off.')
})
