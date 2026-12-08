import Vue from 'vue'
import Vuex from 'vuex'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { actions } from '../actions'
import { mutations } from '../mutations'
import { defaultState } from '../state'
import type { RootState } from '@/store/types'
import { clearPendingLoadedColour, pendingLoadedColour, setPendingLoadedColour } from '@/services/control/loaded-colour'
import { SocketActions } from '@/api/socketActions'

Vue.use(Vuex)

function fixture () {
  const store = new Vuex.Store<RootState>({
    modules: {
      socket: { namespaced: true, state: defaultState(), actions, mutations },
      protection: {
        namespaced: true,
        state: { supported: false, status: null } as unknown as RootState['protection'],
        actions: { onRefused: vi.fn() }
      }
    },
    actions: { reset: vi.fn() }
  })
  return { store }
}

describe('socket store clears pendingLoadedColour on disconnect, Klippy reset, and write error', () => {
  const printer = {}

  afterEach(() => {
    clearPendingLoadedColour()
    vi.restoreAllMocks()
  })

  it('clears pendingLoadedColour on unclean and clean socket close', async () => {
    const { store } = fixture()
    setPendingLoadedColour(printer, 'printer-a', '#D13438', '#2F63C6')
    await store.dispatch('socket/onSocketClose', { code: 1006, wasClean: false })
    expect(pendingLoadedColour.colour).toBeNull()

    setPendingLoadedColour(printer, 'printer-a', '#D13438', '#2F63C6')
    await store.dispatch('socket/onSocketClose', { code: 1000, wasClean: true })
    expect(pendingLoadedColour.colour).toBeNull()
  })

  it('clears pendingLoadedColour on notifyKlippyDisconnected and notifyKlippyShutdown', async () => {
    vi.spyOn(SocketActions, 'serverInfo').mockImplementation(async () => ({}))
    const { store } = fixture()

    setPendingLoadedColour(printer, 'printer-a', '#D13438', '#2F63C6')
    await store.dispatch('socket/notifyKlippyDisconnected')
    expect(pendingLoadedColour.colour).toBeNull()

    setPendingLoadedColour(printer, 'printer-a', '#D13438', '#2F63C6')
    await store.dispatch('socket/notifyKlippyShutdown')
    expect(pendingLoadedColour.colour).toBeNull()
  })

  it('clears pendingLoadedColour on onSocketError for a failed muon_material_colour SAVE_VARIABLE', async () => {
    const { store } = fixture()

    setPendingLoadedColour(printer, 'printer-a', '#D13438', '#2F63C6')
    await store.dispatch('socket/onSocketError', {
      code: 400,
      message: 'Unable to save variable',
      __request__: {
        method: 'printer.gcode.script',
        params: { script: 'SAVE_VARIABLE VARIABLE=muon_material_colour VALUE=\'"D13438"\'' }
      }
    })
    expect(pendingLoadedColour.colour).toBeNull()

    setPendingLoadedColour(printer, 'printer-a', '#D13438', '#2F63C6')
    await store.dispatch('socket/onSocketError', {
      code: 403,
      message: 'Forbidden',
      __request__: {
        method: 'printer.gcode.script',
        params: { script: 'SAVE_VARIABLE VARIABLE=muon_material_colour VALUE=\'"D13438"\'' }
      }
    })
    expect(pendingLoadedColour.colour).toBeNull()
  })

  it('keeps pendingLoadedColour on unrelated gcode script errors', async () => {
    const { store } = fixture()

    setPendingLoadedColour(printer, 'printer-a', '#D13438', '#2F63C6')
    await store.dispatch('socket/onSocketError', {
      code: 400,
      message: 'Must home axis first',
      __request__: {
        method: 'printer.gcode.script',
        params: { script: 'G1 X10' }
      }
    })
    expect(pendingLoadedColour.colour).toBe('#D13438')
  })
})
