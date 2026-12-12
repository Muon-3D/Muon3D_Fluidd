import { expect, it } from 'vitest'
import { FOREIGN_BRANDS, foreignBrand } from '../brands'
import type { ForeignKind } from '../types'

it('supplies generic display metadata for an unrecognized stored kind', () => {
  const kind = 'legacy-printer' as ForeignKind
  expect(foreignBrand(kind)).toEqual({
    kind,
    label: 'Other printer',
    formFactor: 'bed-slinger',
    via: 'direct',
    steps: []
  })
  expect(FOREIGN_BRANDS.some(brand => brand.kind === kind)).toBe(false)
  expect(foreignBrand('octoprint').label).toBe('OctoPrint')
})
