import { expect, it, vi } from 'vitest'
import { SocketActions } from '@/api/socketActions'
import { actions } from '../actions'
import { mutations } from '../mutations'
import { defaultState } from '../state'

vi.mock('@/api/socketActions', () => ({ SocketActions: { serverWrite: vi.fn() } }))

it('keeps saved dashboard expansion data through category changes without registering the old controls', () => {
  const state = defaultState()
  const saved = { ...state, categories: [{ id: '1', name: 'first' }], expanded: [0, 2] }
  mutations.initMacros(state, saved)
  const edit = actions.editCategory as (context: unknown, change: unknown) => void
  const commit = (name: string, payload: unknown) => mutations[name](state, payload)
  edit({ state, commit }, { id: '1', name: 'updated' })
  expect(SocketActions.serverWrite).toHaveBeenCalledOnce()
  expect(SocketActions.serverWrite).toHaveBeenCalledWith('macros', expect.objectContaining({
    categories: [{ id: '1', name: 'updated' }], expanded: [0, 2]
  }))
  expect(actions).not.toHaveProperty('saveExpanded')
  expect(mutations).not.toHaveProperty('setExpanded')
})
