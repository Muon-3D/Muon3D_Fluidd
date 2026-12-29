/** @vitest-environment node */
import { expect, it } from 'vitest'
import * as versions from '../versions'
import semver from 'semver'

it('loads just the original version functions used by the server and update stores', () => {
  expect(Object.keys(versions).sort()).toEqual(['gt', 'gte', 'valid'])
  expect(versions.gt).toBe(semver.gt)
  expect(versions.gte).toBe(semver.gte)
  expect(versions.valid).toBe(semver.valid)
})
