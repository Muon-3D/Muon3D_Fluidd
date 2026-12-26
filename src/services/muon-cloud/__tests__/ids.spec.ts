import { expect, it } from 'vitest'
import type { InstanceConfig } from '@/store/config/types'
import { idText, idTexts, normalInstance, savedList } from '../ids'
import { mayBe, stopIdOf } from '../same-printer'

// KAN-13412: damaged saved data may hold anything where an id belongs. It must cost neither a stop nor the entry.
const entry = (more: Record<string, unknown> = {}) =>
  ({ name: 'Bench', apiUrl: 'http://192.168.1.50', socketUrl: '', active: false, savedAt: 5, ...more }) as unknown as InstanceConfig

it('compares ids as text, whatever they are', () => {
  expect([5, 'AB', null, undefined, ''].map(idText)).toEqual(['5', 'ab', '', '', ''])
  expect(idTexts([5, 'AB', null])).toEqual(['5', 'ab'])
  expect(idTexts('AB')).toEqual([])
  expect(stopIdOf(entry({ stopId: 5 }))).toBeNull()
  expect(mayBe(entry({ notSame: [5, 'AB'] }), 'ab', [])).toBe(false)
})

it('a saved entry loses a damaged id and nothing else: its stop then goes to its address', () => {
  expect(normalInstance(entry({ endpointId: 5, stopId: {}, notSame: [7, 'ab'] }))).toEqual(entry({ notSame: ['ab'] }))
  expect(normalInstance(entry({ endpointId: 5, stopId: 'ab' }))).toEqual(entry({ stopId: 'ab' }))
  expect(normalInstance(entry({ endpointId: 'AB', notSame: 7 }))).toEqual(entry({ endpointId: 'ab' }))
  const sound = entry({ endpointId: 'AB', stopId: 'cd', notSame: ['ef'] })
  expect(normalInstance(sound)).toEqual({ ...sound, endpointId: 'ab' })
})

it('a saved list keeps every entry, without what is none', () => {
  expect(savedList([null, 7, entry(), 'x', entry({ endpointId: 'AB' })])).toEqual([entry(), entry({ endpointId: 'ab' })])
  expect(savedList(null)).toEqual([])
})
