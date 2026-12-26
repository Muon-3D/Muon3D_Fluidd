import { expect, it } from 'vitest'

it.each(['localStorage', 'sessionStorage'] as const)('uses the DOM Storage prototype for %s', key => {
  expect(window[key]).toBeInstanceOf(Storage)
})
