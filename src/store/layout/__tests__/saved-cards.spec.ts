import { expect, it, vi } from 'vitest'
import type { RootState } from '../../types'
import { defaultState } from '../state'
import { getters } from '../getters'
import { mutations } from '../mutations'

function lookup (state = defaultState()) {
  const root = {} as RootState
  const getLayout = getters.getLayout(state, {}, root, {})
  return getters.getConfig(state, { getLayout }, root, {})
}

it('only adds cards with a dashboard layout path, preserving saved rows and their order', () => {
  const state = defaultState()
  const path = 'dashboard-test'
  const saved = [
    { id: 'console-card', enabled: true, collapsed: true },
    { id: 'toolhead-card', enabled: true, collapsed: true }
  ]
  mutations.setInitLayout(state, { layouts: { [path]: { container1: saved } } })
  expect(state.layouts[path].container1).toEqual([...saved, { id: 'camera-card', enabled: true, collapsed: false }])
  expect(state.layouts[path].container2).toEqual([{ id: 'bed-mesh-card', enabled: false, collapsed: false }])
  expect(Object.values(state.layouts.dashboard).flat().map(card => card.id)).toEqual(['camera-card', 'console-card', 'bed-mesh-card'])
  expect(lookup(state)(path, 'console-card').collapsed).toBe(true)
})

it('clones only the requested card, even for a user falling back to the default layout', () => {
  const state = defaultState()
  const read = vi.fn(() => true)
  const camera = { id: 'camera-card', enabled: true, collapsed: false, options: { zoom: 1 } }
  state.layouts.dashboard = { container1: [camera, { id: 'console-card', get enabled () { return read() }, collapsed: false }] }
  const config = lookup(state)
  const value = config('dashboard-other', 'camera-card')
  value.collapsed = true
  value.options.zoom = 2
  expect(camera.collapsed).toBe(false)
  expect(camera.options.zoom).toBe(1)
  expect(read).not.toHaveBeenCalled()
  expect(config('missing', 'camera-card')).toBeUndefined()
  expect(config('dashboard', 'missing')).toBeUndefined()
})
