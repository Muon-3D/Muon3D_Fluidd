import { describe, expect, it } from 'vitest'
import { RESTING } from '../../pose'
import { Arrival, ARRIVE_MS } from '../arrival'

const PLACE = { headX: 0.9, headZ: 0.1, z: 0.8 }

describe('from the still picture to the live view', () => {
  it('stands where the still picture shows it until that is off the page, and is where the printer says in under a second', () => {
    const a = new Arrival()
    expect(a.step(PLACE, PLACE, true, false, 1000)).toEqual(RESTING)
    expect(a.step(PLACE, PLACE, true, false, 5000)).toEqual(RESTING)
    expect(a.step(PLACE, PLACE, true, true, 6000)).toEqual(RESTING)
    const half = a.step(PLACE, PLACE, true, true, 6000 + ARRIVE_MS / 2)
    expect(half.z).toBeCloseTo((RESTING.z + PLACE.z) / 2)
    expect(a.moving).toBe(true)
    expect(a.step(PLACE, PLACE, true, true, 6000 + ARRIVE_MS)).toEqual(PLACE)
    expect(a.moving).toBe(false)
    expect(ARRIVE_MS).toBeLessThan(1000)
    // Once for a view.
    expect(a.step({ ...PLACE, z: 0.1 }, { ...PLACE, z: 0.1 }, true, true, 9000).z).toBe(0.1)
  })

  it('gives way at once when the printer moves by itself', () => {
    const a = new Arrival()
    a.step(PLACE, PLACE, true, true, 0)
    a.step(PLACE, PLACE, true, true, 200)
    // What is drawn lags a little behind it; the report counts.
    const smoothed = { ...PLACE, headX: 0.8999 }
    expect(a.step(smoothed, { ...PLACE, headX: 0.89 }, true, true, 216)).toEqual(smoothed)
    // And stays away, also when it stands still again.
    expect(a.step(PLACE, PLACE, true, true, 232)).toEqual(PLACE)
  })

  it('nothing moves when it may not, neither from the beginning nor from then on', () => {
    expect(new Arrival().step(PLACE, PLACE, false, false, 0)).toEqual(PLACE)
    const a = new Arrival()
    a.step(PLACE, PLACE, true, true, 0)
    a.step(PLACE, PLACE, true, true, 200)
    expect(a.step(PLACE, PLACE, false, true, 216)).toEqual(PLACE)
    expect(a.step(PLACE, PLACE, true, true, 232)).toEqual(PLACE)
  })

  it('has nothing to do where nobody knows a place', () => {
    const a = new Arrival()
    expect(a.step({ ...RESTING }, { ...RESTING }, true, false, 0)).toEqual(RESTING)
    expect(a.moving).toBe(false)
  })
})
