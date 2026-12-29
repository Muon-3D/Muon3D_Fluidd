/** @vitest-environment node */
import { expect, it, vi } from 'vitest'
import * as versions from '../versions'
import semver from 'semver'

it('loads just the original version functions used by the server and update stores', () => {
  expect(Object.keys(versions).sort()).toEqual(['gt', 'gte', 'valid'])
  expect(versions.gt).toBe(semver.gt)
  expect(versions.gte).toBe(semver.gte)
  expect(versions.valid).toBe(semver.valid)
})

it('keeps the full package available to other consumers and out of the getter imports', async () => {
  expect(semver.satisfies('1.2.3', '^1.0.0')).toBe(true)
  const loaded = vi.fn()
  vi.resetModules()
  vi.doMock('semver', async () => {
    loaded()
    return vi.importActual('semver')
  })
  try {
    await import('@/store/version/getters')
    await import('@/store/server/getters')
    expect(loaded).not.toHaveBeenCalled()
  } finally {
    vi.doUnmock('semver')
    vi.resetModules()
  }
})
