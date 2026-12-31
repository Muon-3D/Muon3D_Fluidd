import { describe, expect, it } from 'vitest'
import { haltedSincePress, klipperRestartAtRest, restFactsFrom } from '../at-rest'
import { HALTED, NOT_AT_REST, restStore } from '@/components/widgets/filesystem/__tests__/rest-store'

describe('klipperRestartAtRest (KAN-15328): the System page and the config editor judge by this', () => {
  const atRest = (over: Record<string, unknown>) => {
    const store = restStore()
    Object.assign(store.is, over)
    return klipperRestartAtRest(restFactsFrom(store))
  }

  it('a ready, idle, cold printer is at rest', () => {
    expect(atRest({})).toBe(true)
  })

  it.each(NOT_AT_REST)('%s: not at rest', (_, over) => {
    expect(atRest(over)).toBe(false)
  })

  it.each(['error', 'shutdown'])('a Klipper in %s runs no print, whatever its page still holds: at rest', klippy => {
    expect(atRest({ ready: false, klippy, state: 'printing', job: 'printing', stale: true, reporting: false, heater: { temperature: 200, target: 200 } })).toBe(true)
  })

  it.each(HALTED)('ready at the press, %s now: halted since the press', (_, over) => {
    const store = restStore()
    Object.assign(store.is, over)
    expect(haltedSincePress(true, store)).toBe(true)
    expect(haltedSincePress(false, store)).toBe(false)
  })

  it('a Klipper still ready has not halted since the press', () => {
    expect(haltedSincePress(true, restStore())).toBe(false)
  })

  it('each of the three facts alone is enough', () => {
    const rest = { printAtStake: false, atWork: false, hotNow: false }
    expect(klipperRestartAtRest(rest)).toBe(true)
    for (const key of ['printAtStake', 'atWork', 'hotNow'] as const) expect(klipperRestartAtRest({ ...rest, [key]: true })).toBe(false)
  })
})
