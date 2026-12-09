import { shallowMount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Vue from 'vue'
import Vuex from 'vuex'
import { Component, Mixins } from 'vue-property-decorator'
import JobsMixin, { JOBS_LIST_TIMEOUT_MS, JOBS_LIST_TIMEOUT_BLUETOOTH_MS } from '../jobs'
import { SocketActions } from '@/api/socketActions'
import { actions } from '@/store/files/actions'
import { getters } from '@/store/files/getters'
import { mutations } from '@/store/files/mutations'
import { defaultState as filesState } from '@/store/files/state'
import { cloudState } from '@/services/muon-cloud/state'

vi.mock('@/services/muon-ble/link', () => ({ bluetoothCarrying: vi.fn((id: string) => id === 'bt-printer') }))

Vue.use(Vuex)

@Component({ template: '<div />' })
class Host extends Mixins(JobsMixin) {
  get wantsListing () { return true }
}

function mountHost (socket: { connected: boolean } = { connected: true }) {
  const files = { namespaced: true, state: filesState(), getters, mutations, actions }
  const store = new Vuex.Store({
    modules: {
      files,
      socket: { namespaced: true, state: socket, getters: { getConnectionState: (s: any) => s.connected, getApiConnected: () => true, getConnectingState: () => false } }
    }
  })
  const wrapper = shallowMount(Host as any, { store })
  return { wrapper, store, vm: wrapper.vm as any, socket }
}

/** What the printer answers for an empty folder. */
const emptyListing = { disk_usage: { total: 1, used: 0, free: 1 }, files: [], dirs: [] }

describe('the file list never spins forever (KAN-9461)', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); cloudState.activePrinterId = null })

  it('an answered but empty directory is a loaded, empty directory', async () => {
    const { vm, store } = mountHost()
    await store.dispatch('files/onServerFilesGetDirectory', { ...emptyListing, __request__: { params: { root: 'gcodes', path: 'gcodes' } } })
    expect(vm.listLoaded).toBe(true)
    expect(vm.entries).toEqual([])
    expect(vm.loaded).toBe(true)
    expect(vm.listFailed).toBe(false)
  })

  it('a listing that resolves with nothing, on an open socket, is the error state', async () => {
    vi.spyOn(SocketActions, 'serverFilesGetDirectory').mockResolvedValue(undefined)
    const { vm } = mountHost()
    await vm.loadFiles()
    expect(vm.listFailed).toBe(true)
    expect(vm.listBusy).toBe(false)
  })

  it('a listing that never answers is the error state after the timeout, and not before', async () => {
    vi.spyOn(SocketActions, 'serverFilesGetDirectory').mockReturnValue(new Promise(() => {}))
    const { vm } = mountHost()
    vm.loadFiles()
    await vi.advanceTimersByTimeAsync(JOBS_LIST_TIMEOUT_MS - 1)
    expect(vm.listFailed).toBe(false)
    await vi.advanceTimersByTimeAsync(2)
    expect(vm.listFailed).toBe(true)
  })

  it('over Bluetooth it waits longer', async () => {
    cloudState.activePrinterId = 'bt-printer'
    vi.spyOn(SocketActions, 'serverFilesGetDirectory').mockReturnValue(new Promise(() => {}))
    const { vm } = mountHost()
    vm.loadFiles()
    await vi.advanceTimersByTimeAsync(JOBS_LIST_TIMEOUT_MS + 1000)
    expect(vm.listFailed).toBe(false)
    await vi.advanceTimersByTimeAsync(JOBS_LIST_TIMEOUT_BLUETOOTH_MS - JOBS_LIST_TIMEOUT_MS)
    expect(vm.listFailed).toBe(true)
  })

  it('a late answer after the timeout still shows the files', async () => {
    let answer: (v: unknown) => void = () => {}
    vi.spyOn(SocketActions, 'serverFilesGetDirectory').mockReturnValue(new Promise(resolve => { answer = resolve }))
    const { vm, store } = mountHost()
    vm.loadFiles()
    await vi.advanceTimersByTimeAsync(JOBS_LIST_TIMEOUT_MS + 1)
    expect(vm.listFailed).toBe(true)
    await store.dispatch('files/onServerFilesGetDirectory', { ...emptyListing, __request__: { params: { root: 'gcodes', path: 'gcodes' } } })
    answer(emptyListing)
    expect(vm.listLoaded).toBe(true)
  })

  it('the socket reopening with no listing asks once; an open socket that stays open does not ask again', async () => {
    const ask = vi.spyOn(SocketActions, 'serverFilesGetDirectory').mockResolvedValue(undefined)
    const { vm, store } = mountHost({ connected: false })
    await vm.loadFiles()
    // Not open: the failure is the timer's, not an instant one.
    expect(vm.listFailed).toBe(false)
    ask.mockClear()
    Object.assign((store.state as any).socket, { connected: true })
    await vm.$nextTick()
    expect(ask).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(JOBS_LIST_TIMEOUT_MS * 3)
    expect(ask).toHaveBeenCalledTimes(1)
  })

  it('the socket reopening with the listing already there does not ask', async () => {
    const ask = vi.spyOn(SocketActions, 'serverFilesGetDirectory').mockResolvedValue(undefined)
    const { vm, store } = mountHost({ connected: false })
    await store.dispatch('files/onServerFilesGetDirectory', { ...emptyListing, __request__: { params: { root: 'gcodes', path: 'gcodes' } } })
    Object.assign((store.state as any).socket, { connected: true })
    await vm.$nextTick()
    expect(ask).not.toHaveBeenCalled()
  })
})
