import { HomingGlide, homingEnds } from '../homing-glide'
import { LiveSync } from '../live-sync'
import { PlacementSmoother } from '../smooth-placement'
import { FITTED } from '../look/clips/examples'
import { NOTHING_KNOWN, type Axis } from '../look/clips/state'

/** As an M1's configuration comes with configfile.settings. */
const SETTINGS = {
  stepper_x: { position_endstop: 200, homing_positive_dir: true, position_min: 0, position_max: 200.1, homing_speed: 60 },
  stepper_y: { position_endstop: 180, homing_positive_dir: true, position_min: -0.3, position_max: 180.1, homing_speed: 60 },
  stepper_z: { position_endstop: 0, position_min: -4, position_max: 160, homing_speed: 5 },
  load_cell_home_z: { fast_speed: 10 }
}
const ENDS = homingEnds(SETTINGS)
const ALL: Axis[] = ['x', 'y', 'z']

/**
 * What an M1 reports while it homes all three, four times a second, as its macros and Klipper make it: Y before X; numbers
 * set for the search (Y from -90, X from -100, the plate from 160) and set right once an end is found; short ways back
 * before each search; at last the plate comes down until it touches, and goes 10 mm up again.
 */
function * reports (): Generator<{ at: number, live: [number, number, number], velocity: number, homed: string }> {
  let at = 0
  const live: [number, number, number] = [60, 40, 50]
  let homed = 'xyz'
  const say = (velocity: number) => {
    at += 250
    return { at, live: [...live] as [number, number, number], velocity, homed }
  }
  function * go (axis: number, to: number, speed: number) {
    while (Math.abs(to - live[axis]) > 1e-6) {
      const step = Math.min(Math.abs(to - live[axis]), speed / 4)
      live[axis] += Math.sign(to - live[axis]) * step
      yield say(speed)
    }
  }
  yield say(0)
  homed = 'xy'
  live[2] = 100
  yield * go(2, 110, 15)
  // Y: 10 mm back, then towards its stop at 180, which it meets after 150 mm by the search's numbers.
  yield * go(1, 30, 60)
  live[1] = -90
  yield * go(1, 60, 60)
  live[1] = 180
  yield say(0)
  // X the same; Y gives way first.
  yield * go(1, 170, 80)
  yield * go(0, 50, 60)
  live[0] = -100
  yield * go(0, 50, 60)
  live[0] = 200
  yield say(0)
  // To the place where the plate is touched.
  for (let i = 1; i <= 5; i++) {
    live[0] = 200 - 20 * i
    live[1] = 170 - 20.8 * i
    yield say(130)
  }
  homed = 'xyz'
  live[2] = 160
  yield say(0)
  yield * go(2, 112, 10)
  live[2] = 0
  yield say(0)
  yield * go(2, 10, 10)
  yield say(0)
}

/** Plays it into a sync and draws thirty pictures a second; what is drawn, and what the page is told. */
function play (sync: LiveSync, more: (t: number) => void = () => {}) {
  const drawn: Array<{ t: number, x: number, y: number, z: number, now: string, guided: boolean }> = []
  sync.setPose({ x: 60, y: 40, z: 50, led: false, progress: 0 })
  sync.frame(0)
  sync.setHoming(ALL, ENDS, 0)
  let t = 0
  // As the viewer does with whatever it is given.
  const smooth = new PlacementSmoother()
  const until = (to: number) => {
    for (; t < to; t += 33) {
      more(t)
      const f = sync.frame(t)
      const p = smooth.step({ headX: f.drawn.x!, headZ: f.drawn.y!, z: f.drawn.z! }, { headX: true, headZ: true, z: true }, t)
      drawn.push({ t, x: p.headX, y: p.headZ, z: p.z, now: sync.homing.now, guided: f.guided })
    }
  }
  for (const r of reports()) {
    until(r.at)
    sync.setPose({ x: r.homed.includes('x') ? r.live[0] : null, y: r.homed.includes('y') ? r.live[1] : null, z: r.homed.includes('z') ? r.live[2] : null, led: false, progress: 0 })
    sync.observe({ at: r.at, live: r.live, velocity: r.velocity, extruderVelocity: 0, target: r.live, speedFactor: 1, filePosition: null })
  }
  until(t + 300)
  const over = t
  sync.setHoming([], ENDS, t)
  until(t + 2500)
  return { drawn, over }
}

describe('the ends of the axes', () => {
  it('are the printer’s own settings', () => {
    expect(ENDS).toEqual({ x: { at: 200, up: true, speed: 60 }, y: { at: 180, up: true, speed: 60 }, z: { at: 0, up: false, speed: 10 } })
  })
  it('are left out where the printer names none, not guessed', () => {
    expect(homingEnds(undefined)).toEqual({})
    expect(homingEnds({ stepper_x: { position_max: 200 }, stepper_z: { position_endstop: 'probe' } })).toEqual({})
  })
  it('know the direction as Klipper works it out when it isn’t said', () => {
    expect(homingEnds({ stepper_x: { position_endstop: 0, position_max: 200 }, stepper_y: { position_endstop: 195, position_max: 200 } })).toMatchObject({ x: { up: false }, y: { up: true } })
  })
})

describe('a homing', () => {
  it('sees the axes in the order the printer takes them, whatever the search’s numbers are', () => {
    const { drawn } = play(new LiveSync())
    const order = drawn.map(d => d.now).filter((n, i, all) => n !== all[i - 1])
    expect(order).toEqual(['unknown', 'y', 'x', 'z', 'none'])
  })

  it('never jumps: from where it is drawn to each end, waits there, then on to the place reported', () => {
    const { drawn, over } = play(new LiveSync())
    // 80 mm a second is 2.7 mm a picture; a jump of the search's numbers is 100 mm and more.
    for (const a of ALL) for (let i = 1; i < drawn.length; i++) expect(Math.abs(drawn[i][a] - drawn[i - 1][a]), `${a} at ${drawn[i].t}`).toBeLessThan(9)
    const during = (now: string) => drawn.filter(d => d.now === now)
    // First the plate goes 10 mm up, then Y as much back, as the printer takes them; the rest waits where it was drawn.
    expect(during('unknown').every(d => d.x === 60 && d.y <= 40 && d.y >= 29.9 && d.z >= 50 && d.z <= 60.1)).toBe(true)
    // What falls between the last place and the first of the search's numbers isn't told: up to 4 mm.
    expect(during('unknown').at(-1)!.z).toBeGreaterThan(55)
    expect(Math.min(...during('unknown').map(d => d.y))).toBeLessThan(33)
    // Then Y goes to its stop at 180, and X and the plate wait.
    expect(during('y').every(d => d.x <= 60 && d.x >= 49.9 && d.z > 55 && d.z <= 60.1)).toBe(true)
    const y = during('y').map(d => d.y).slice(8)
    const top = y.indexOf(Math.max(...y))
    expect(y[top]).toBeGreaterThan(175)
    expect(y.slice(1, top + 1).every((v, i) => v >= y[i])).toBe(true)
    // X goes to its own; from there the head leaves for the place of the touch while the plate still waits.
    expect(Math.max(...during('x').map(d => d.x))).toBeGreaterThan(190)
    expect(during('x').every(d => d.z > 55 && d.z <= 60.1)).toBe(true)
    // The plate comes down to the nozzle, never up to where the search's numbers begin.
    expect(Math.max(...during('z').map(d => d.z))).toBeLessThanOrEqual(60.1)
    expect(Math.min(...during('z').map(d => d.z))).toBeLessThan(12)
    // The head is meanwhile where the printer says it is.
    expect(during('z').at(-1)!.x).toBeCloseTo(100, 1)
    expect(during('z').at(-1)!.y).toBeCloseTo(66, 1)
    // And in the end everything is.
    expect(drawn.at(-1)!.guided).toBe(false)
    expect([drawn.at(-1)!.x, drawn.at(-1)!.y, drawn.at(-1)!.z].map(Math.round)).toEqual([100, 66, 10])
    expect(drawn.filter(d => d.t < over && d.now !== 'none').every(d => d.guided)).toBe(true)
  })

  it('takes the head to the place of the plate’s touch along both axes at once, as the printer does', () => {
    const { drawn } = play(new LiveSync())
    // From the end X has just found, 200 and 170, to 100 and 66.
    const from = drawn.findIndex(d => d.now !== 'y' && d.x > 199.5)
    const way = drawn.slice(from).map(d => ({ t: d.t, x: (200 - d.x) / 100, y: (170 - d.y) / 104 }))
    const half = (k: 'x' | 'y') => way.find(d => d[k] > 0.5)!.t
    expect(Math.abs(half('x') - half('y'))).toBeLessThan(250)
  })

  it('only the plate is homed: the head goes over to the touch with the printer, not when the plate comes down', () => {
    // G28 Z after the wipe: X and Y keep their places (print.cfg, step 3).
    const g = new HomingGlide()
    const at = (x: number, y: number, z: number | null = 8) => ({ x, y, z })
    g.frame(at(100, 13.5), 0)
    g.set(ALL, ENDS, 0)
    g.observe([100, 13.5, 8], 0, 0)
    g.frame(at(100, 13.5), 10)
    g.observe([97, 41, 8], 130, 250)
    g.frame(at(97, 41), 260)
    g.observe([95, 66, 8], 130, 450)
    const { place } = g.frame(at(95, 66), 1400)
    expect([place.x, place.y]).toEqual([95, 66])
  })

  it('does so before the page has heard that they are homed, which comes a second later than the way itself', () => {
    const g = new HomingGlide()
    const nobody = { x: null, y: null, z: null }
    g.frame({ x: 190, y: 160, z: 40 }, 0)
    g.set(ALL, ENDS, 0)
    g.seeks('y', 0)
    g.frame(nobody, 600)
    g.seeks('x', 600)
    g.frame(nobody, 1200)
    g.observe([200, 170, 40], 0, 1200)
    g.observe([180, 149, 40], 130, 1450)
    g.frame(nobody, 1460, [179, 148, 40])
    const { place } = g.frame(nobody, 2600, [120, 87, 40])
    expect([place.x, place.y, place.z]).toEqual([120, 87, 40])
  })

  it('follows the head again once the plate’s turn has come, also when the printer calls it homed a report later', () => {
    const g = new HomingGlide()
    const nobody = { x: null, y: null, z: null }
    g.frame(nobody, 0)
    g.set(ALL, ENDS, 0)
    g.seeks('x', 0)
    g.frame(nobody, 3000)
    g.seeks('z', 3000)
    expect(g.frame(nobody, 3033).place.x).toBe(200)
    g.frame({ x: 100, y: 66, z: null }, 3250)
    expect(g.frame({ x: 100, y: 66, z: null }, 6000).place).toMatchObject({ x: 100, y: 66 })
  })

  it('waits at the end for as long as the axis isn’t done', () => {
    const g = new HomingGlide()
    g.frame({ x: 100, y: 90, z: 40 }, 0)
    g.set(ALL, ENDS, 0)
    g.seeks('x', 0)
    expect(g.frame({ x: -90, y: 90, z: 40 }, 60_000)).toMatchObject({ place: { x: 200 }, moving: false, guided: true })
  })

  it('starts from where the head is drawn when nobody knew where it was', () => {
    const g = new HomingGlide()
    const nobody = { x: null, y: null, z: null }
    expect(g.frame(nobody, 0).place).toEqual(nobody)
    g.set(ALL, ENDS, 0)
    const rest = g.frame(nobody, 10).place
    g.seeks('y', 10)
    const soon = g.frame(nobody, 60).place
    expect(rest.y).toBeGreaterThan(90)
    expect(soon.y! - rest.y!).toBeGreaterThanOrEqual(0)
    expect(soon.y! - rest.y!).toBeLessThan(3)
  })

  it('stays where it is when it is given up, until the printer has a place for it again', () => {
    const g = new HomingGlide()
    g.frame({ x: 100, y: 90, z: 40 }, 0)
    g.set(ALL, ENDS, 0)
    g.seeks('y', 0)
    const half = g.frame({ x: 100, y: -60, z: 40 }, 800).place.y!
    // Given up: nothing is homed any more.
    const nobody = { x: null, y: null, z: null }
    g.frame(nobody, 810)
    g.set([], ENDS, 820)
    const held = g.frame(nobody, 5000)
    expect(held.moving).toBe(false)
    expect(held.place.y!).toBeGreaterThan(half - 1)
    expect(held.place.y!).toBeLessThan(180)
    // Homed later by somebody else: it goes there from where it is drawn.
    const first = g.frame({ x: 10, y: 20, z: 30 }, 5033).place.y!
    expect(Math.abs(first - held.place.y!)).toBeLessThan(3)
    expect(g.frame({ x: 10, y: 20, z: 30 }, 8000)).toMatchObject({ place: { x: 10, y: 20, z: 30 }, guided: false })
  })

  it('an emergency stop freezes it', () => {
    const sync = new LiveSync()
    sync.setPose({ x: 100, y: 90, z: 40, led: false, progress: 0 })
    sync.setMachine({ ...FITTED }, 0)
    sync.frame(0)
    sync.setHoming(ALL, ENDS, 0)
    sync.homing.seeks('y', 0)
    const at = sync.frame(700).drawn.y!
    sync.setMachine({ ...FITTED, activity: 'stopped' }, 700)
    expect(sync.frame(3000)).toMatchObject({ drawn: { y: at }, guided: true })
    // Unplugged, and later starting again: it stands there until the printer says that it runs.
    sync.setMachine({ ...NOTHING_KNOWN, activity: 'offline' }, 4000)
    expect(sync.frame(6000)).toMatchObject({ drawn: { y: at }, guided: true })
    sync.setMachine({ ...FITTED, activity: 'unknown' }, 7000)
    for (const now of [7000, 7500, 9000]) expect(sync.frame(now)).toMatchObject({ drawn: { y: at }, guided: true })
    // Then it glides from there to where the printer says it is.
    sync.setMachine({ ...FITTED }, 10_000)
    expect(sync.frame(10_000).drawn.y).toBeCloseTo(at)
    expect(sync.frame(20_000)).toMatchObject({ drawn: { y: 90 }, guided: false })
  })

  it('a touch that failed is not taken for the plate being found', () => {
    const g = new HomingGlide()
    g.frame({ x: 100, y: 66, z: 40 }, 0)
    g.set(ALL, ENDS, 0)
    let at = 0
    const z = (v: number, speed = 10) => {
      at += 250
      g.observe([100, 66, v], speed, at)
    }
    for (const v of [160, 157.5, 155, 152.5]) z(v)
    expect(g.now).toBe('z')
    // It lifts and begins again, by numbers far from the end.
    for (const v of [155, 157.5, 160]) z(v)
    expect(g.now).toBe('z')
    expect(g.frame({ x: 100, y: 66, z: 160 }, at + 9000).place.z).toBe(0)
    // Found: up from the plate, by numbers near it.
    z(0, 0)
    for (const v of [2.5, 5]) z(v)
    expect(g.now).toBe('none')
  })

  it('doesn’t move an axis whose end nobody names', () => {
    const g = new HomingGlide()
    g.frame({ x: 100, y: 90, z: 40 }, 0)
    g.set(ALL, {}, 0)
    g.seeks('x', 0)
    expect(g.frame({ x: -20, y: 90, z: 40 }, 4000)).toMatchObject({ place: { x: 100 }, moving: false })
  })

  it('is there at once for a person who asked for less motion', () => {
    const g = new HomingGlide()
    g.reducedMotion = true
    g.frame({ x: 100, y: 90, z: 40 }, 0)
    g.set(ALL, ENDS, 0)
    g.seeks('x', 0)
    expect(g.frame({ x: -90, y: 90, z: 40 }, 1)).toMatchObject({ place: { x: 200 }, moving: false })
    g.set([], ENDS, 2)
    expect(g.frame({ x: 190, y: 170, z: 10 }, 3)).toEqual({ place: { x: 190, y: 170, z: 10 }, moving: false, guided: false })
  })
})

it('without a homing the head and the plate are drawn where the printer says, to the number', () => {
  const g = new HomingGlide()
  for (const [i, x] of [10, 150, 20].entries()) expect(g.frame({ x, y: 90, z: null }, i * 10)).toEqual({ place: { x, y: 90, z: null }, moving: false, guided: false })
})
