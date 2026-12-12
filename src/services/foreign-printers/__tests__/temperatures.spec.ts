import { expect, it, vi } from 'vitest'
import { temp } from '../adapters/base'

vi.mock('@/services/muon-cloud/discovery', () => ({ lanFetch: vi.fn() }))

it.each([NaN, Infinity, -Infinity])('omits a temperature reading with actual %s', actual => {
  expect(temp('nozzle', actual, actual)).toBeNull()
})

it.each([NaN, Infinity, -Infinity])('preserves the actual temperature when the target is %s', target => {
  expect(temp('nozzle', 25, target)).toEqual({ id: 'nozzle', actual: 25, target: null })
})

it('preserves finite temperatures, including zero', () => {
  expect(temp('bed', 0, 60)).toEqual({ id: 'bed', actual: 0, target: 60 })
})
