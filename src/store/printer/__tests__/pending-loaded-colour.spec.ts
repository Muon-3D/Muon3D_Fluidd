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
      printer: { namespaced: true, state: defaultState(), actions, mutations },
      socket: {
        namespaced: true,
        state: { acceptingNotifications: true } as RootState['socket'],
        mutations: {
          setAcceptNotifications (state, val: boolean) {
            state.acceptingNotifications = val
          }
        }
      },
      server: {
        namespaced: true,
        state: { config: {} } as RootState['server']
      },
      config: {
        namespaced: true,
        state: { uiSettings: { general: { enableDiagnostics: false } } } as RootState['config']
      },
      charts: {
        namespaced: true,
        state: { chart: [] } as unknown as RootState['charts'],
        mutations: { setChartEntry: vi.fn() }
      }
    }
  })
  return { store }
}

describe('printer store pendingLoadedColour lifecycle', () => {
  afterEach(() => {
    clearPendingLoadedColour()
    vi.restoreAllMocks()
  })

  it('clears pendingLoadedColour when save_variables moves away from baseline, preventing ABA resurrection', async () => {
    const { store } = fixture()
    setPendingLoadedColour(store.state.printer.printer, 'printer-a', '#D13438', '#2F63C6')

    // Unrelated update or same baseline keeps pending state.
    await store.dispatch('printer/onNotifyStatusUpdate', {
      save_variables: { variables: { muon_material: 'PLA', muon_material_colour: '2F63C6' } }
    })
    expect(pendingLoadedColour.colour).toBe('#D13438')

    // Confirmed colour moves to Green -> pending state is cleared.
    await store.dispatch('printer/onNotifyStatusUpdate', {
      save_variables: { variables: { muon_material: 'PLA', muon_material_colour: '3A9F4F' } }
    })
    expect(pendingLoadedColour.colour).toBeNull()
    expect(pendingLoadedColour.printer).toBeNull()

    // Returning to the original baseline (Blue) does not resurrect Red.
    await store.dispatch('printer/onNotifyStatusUpdate', {
      save_variables: { variables: { muon_material: 'PLA', muon_material_colour: '2F63C6' } }
    })
    expect(pendingLoadedColour.colour).toBeNull()
  })

  it('clears pendingLoadedColour on onPrinterObjectsSubscribe even when status is still at the old baseline', async () => {
    vi.spyOn(SocketActions, 'serverGcodeStore').mockImplementation(async () => {})
    vi.spyOn(SocketActions, 'printerGcodeHelp').mockImplementation(async () => {})
    vi.spyOn(SocketActions, 'serverTemperatureStore').mockImplementation(async () => {})

    const { store } = fixture()
    setPendingLoadedColour(store.state.printer.printer, 'printer-a', '#D13438', '#2F63C6')

    await store.dispatch('printer/onPrinterObjectsSubscribe', {
      status: {
        save_variables: { variables: { muon_material: 'PLA', muon_material_colour: '2F63C6' } }
      }
    })
    expect(pendingLoadedColour.colour).toBeNull()
    expect(pendingLoadedColour.printer).toBeNull()
  })

  it('clears pendingLoadedColour on printer/reset so detached printer objects are not retained', async () => {
    const { store } = fixture()
    setPendingLoadedColour(store.state.printer.printer, 'printer-a', '#D13438', '#2F63C6')

    await store.dispatch('printer/reset')
    expect(pendingLoadedColour.colour).toBeNull()
    expect(pendingLoadedColour.printer).toBeNull()
  })
})
