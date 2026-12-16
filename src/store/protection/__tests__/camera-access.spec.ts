import Vue from 'vue'
import Vuex from 'vuex'
import { describe, expect, it, vi } from 'vitest'
import { cameraAccessOf, isCameraOwner } from '@/router/printerSections'
import { protection } from '../index'
import { server } from '@/store/server'
import { actions as socketActions } from '@/store/socket/actions'
import { parseProtectionStatus } from '../helpers'
import type { RootState } from '@/store/types'

vi.mock('@/api/socketActions', () => ({
  SocketActions: { serverMuonGetProtection: vi.fn(), serverInfo: vi.fn(), machineUpdateStatus: vi.fn() }
}))
vi.mock('@/eventBus', () => ({ EventBus: { $emit: vi.fn() } }))
vi.mock('@/services/gates', () => ({ resetGates: vi.fn() }))

Vue.use(Vuex)

const components = ['file_manager', 'muon_protection', 'muon_link']

/** The real server and protection modules, the way the app composes them. */
function fixture () {
  const reset = vi.fn(async ({ commit }: { commit: (m: string) => void }, modules: string[]) => {
    for (const m of modules) if (['server', 'protection'].includes(m)) commit(`${m}/setReset`)
  })
  const store = new Vuex.Store<RootState>({
    modules: { server, protection, socket: { namespaced: true, state: { open: false }, actions: socketActions, mutations: { setReset () {}, setSocketConnecting () {}, setSocketOpen () {} } } },
    actions: { reset }
  } as never)
  store.commit('server/setServerInfo', { components, klippy_connected: true, klippy_state: 'ready', failed_components: [], registered_directories: [], warnings: [] })
  return store
}

// Moonraker's answer, as the store has it: a numeric level.
const answer = (level: 0 | 1, identity = false) => parseProtectionStatus({
  level, name: 'x', protected_surfaces: [], excluded_surfaces: [], caller_has_identity: identity, changeable_by_caller: false
})
const owner = (store: ReturnType<typeof fixture>) =>
  isCameraOwner(store.getters['protection/isLocked'] as boolean, cameraAccessOf(store))

describe('camera ownership across a reconnect', () => {
  it('is decided through the real components rule, and waits for the status', async () => {
    const store = fixture()
    expect(store.getters['server/isMuonPrinter']).toBe(true)
    expect(owner(store)).toBe(false)
    await store.dispatch('protection/init')
    expect(owner(store)).toBe(false)
    store.commit('protection/setStatus', answer(0))
    expect(owner(store)).toBe(true)
  })

  it('is not an owner after an unclean disconnect until the new status arrives', async () => {
    const store = fixture()
    await store.dispatch('protection/init')
    store.commit('protection/setStatus', answer(1, true))
    expect(owner(store)).toBe(true)

    await store.dispatch('socket/onSocketClose', { wasClean: false })
    expect(store.state.protection.status).toBeNull()
    expect(store.state.protection.supported).toBeNull()
    expect(owner(store)).toBe(false)
  })

  it('is not an owner after a Klippy restart, either', async () => {
    const store = fixture()
    store.commit('protection/setStatus', answer(0))
    expect(owner(store)).toBe(true)
    await store.dispatch('reset', ['protection'])
    expect(owner(store)).toBe(false)
  })

  it('clears an old status when init asks again, and a failed answer leaves it unknown (closed)', async () => {
    const store = fixture()
    store.commit('protection/setStatus', answer(0))
    await store.dispatch('protection/init')
    // get_protection errored: errors go to socket/onSocketError, never to protection/onStatus.
    expect(store.state.protection.status).toBeNull()
    expect(owner(store)).toBe(false)
  })

  it('stays locked for a locked browser once the new status arrives', async () => {
    const store = fixture()
    await store.dispatch('protection/init')
    store.commit('protection/setStatus', answer(1, false))
    expect(owner(store)).toBe(false)
  })
})
