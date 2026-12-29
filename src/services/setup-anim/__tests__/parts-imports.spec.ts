import { expect, it, vi } from 'vitest'
import { gateMissing, missingFor } from '../parts'

const loaded = vi.hoisted(() => vi.fn())
vi.mock('../setup-anim', async importOriginal => {
  loaded()
  return importOriginal()
})

it('checks all missing parts in drawing order without starting the drawing module', async () => {
  const { SETUP_STEPS } = await vi.importActual<typeof import('../setup-anim')>('../setup-anim')
  const reasons = ['plate_absent', 'column_unknown', 'column_unlocked', 'column_absent', 'toolhead_disconnected']
  const steps = ['plate', 'lever', 'lever', 'spine', 'toolhead']
  for (let mask = 0; mask < 2 ** reasons.length; mask++) {
    const included = (_: string, i: number) => Boolean(mask & (1 << i))
    const missing = reasons.filter(included)
    const status = { m1_machine: { missing: { print: missing }, gate: { missing } } }
    const expected = SETUP_STEPS.filter(step => steps.filter(included).includes(step))
    expect(missingFor(status, 'print')).toEqual(expected)
    expect(gateMissing(status)).toEqual(expected)
  }
  expect(loaded).not.toHaveBeenCalled()
})
