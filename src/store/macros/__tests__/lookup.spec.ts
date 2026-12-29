import { expect, it } from 'vitest'
import type { RootState } from '../../types'
import { getters } from '../getters'
import { defaultState } from '../state'
import type { Macro } from '../types'

it('matches macros to preferences and categories in one pass, keeping printer order', () => {
  let names = 0
  let groups = 0
  const state = defaultState()
  state.categories = Array.from({ length: 25 }, (_, i) => ({
    get id () { groups++; return String(i) },
    name: 'group' + i
  }))
  state.stored = Array.from({ length: 500 }, (_, i) => ({
    get name () { names++; return 'item' + i },
    visible: i !== 0,
    categoryId: String(i % 25)
  }))
  const printer = {
    ...Object.fromEntries(state.stored.map((_, i) => ['gcode_macro ITEM' + i, { value: i }])),
    'gcode_macro _HIDDEN': {},
    configfile: { settings: { 'gcode_macro item0': { description: 'test' } } }
  }
  const root = { printer: { printer } } as unknown as RootState
  const macros = getters.getMacros(state, {}, root, {}) as Macro[]
  expect(macros).toHaveLength(500)
  expect(macros[0]).toMatchObject({ name: 'item0', visible: false, variables: { value: 0 }, config: { description: 'test' } })
  expect(macros[499]).toMatchObject({ name: 'item499', category: { name: 'group24' } })
  // One read for the lookup, one for copying the stored attributes.
  expect({ names, groups }).toEqual({ names: 1000, groups: 25 })
})

it('uses the first match for duplicates and keeps defaults for missing or removed groups', () => {
  const state = defaultState()
  state.categories = [{ id: '1', name: 'first' }, { id: '1', name: 'second' }]
  state.stored = [
    { name: 'one', alias: 'kept', visible: false, categoryId: '1' },
    { name: 'one', alias: 'ignored', visible: true },
    { name: 'two', visible: true, categoryId: 'gone' }
  ]
  const printer = { 'gcode_macro ONE': {}, 'gcode_macro two': {}, 'gcode_macro THREE': {}, configfile: { settings: {} } }
  const root = { printer: { printer } } as unknown as RootState
  const read = () => getters.getMacros(state, {}, root, {}) as Macro[]
  expect(read()).toMatchObject([
    { name: 'one', alias: 'kept', visible: false, category: { name: 'first' } },
    { name: 'two', categoryId: '0' },
    { name: 'three', alias: '', visible: true, categoryId: '0' }
  ])
  state.stored.shift()
  expect(read()[0]).toMatchObject({ name: 'one', alias: 'ignored', visible: true, categoryId: '0' })
})

it('still returns matching rows if a trailing saved row is empty', () => {
  const state = defaultState()
  state.stored = [{ name: 'one', categoryId: '1', visible: false }, null as never]
  state.categories = [{ id: '1', name: 'first' }, null as never]
  const root = { printer: { printer: { 'gcode_macro ONE': {}, configfile: { settings: {} } } } } as unknown as RootState
  expect(getters.getMacros(state, {}, root, {})).toMatchObject([{ name: 'one', visible: false, category: { name: 'first' } }])
})
