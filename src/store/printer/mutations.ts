import Vue from 'vue'
import type { MutationTree } from 'vuex'
import type { PrinterState } from './types'
import { defaultState } from './state'
import { consola } from 'consola'
import { get } from 'lodash-es'

export const mutations: MutationTree<PrinterState> = {
  /**
   * Reset state
   */
  setReset (state) {
    Object.assign(state, defaultState())
  },

  /**
   * The values held are from before the connection dropped, or before Klipper stopped: true until the first full state
   * since is there. What reads the heat counts them as not known meanwhile (heatOf).
   */
  setReadingsStale (state, stale: boolean) {
    Vue.set(state.printer, 'readingsStale', stale)
  },

  setPrinterInfo (state, payload) {
    Vue.set(state.printer, 'info', payload)
  },

  setQueryEndstops (state, payload) {
    state.printer.endstops = payload
  },

  setPrinterObjectList (state, keys: string[]) {
    const listed = new Set<string>(state.printer.objects)
    for (const key of keys) listed.add(key)
    if (listed.size !== state.printer.objects.length) state.printer.objects = [...listed]
  },

  setClearEndStops (state) {
    state.printer.endstops = {}
  },

  setClearScrewsTiltAdjust (state) {
    state.printer.screws_tilt_adjust = {}
  },

  setResetCurrentFile (state) {
    const newState = defaultState().printer.current_file
    consola.debug('resetting current file', newState)
    Vue.set(state.printer, 'current_file', newState)
  },

  setSocketNotify (state, payload) {
    if (typeof payload.payload === 'object') {
      const o = get(state.printer, payload.key)
      if (o === undefined) {
        // Object is not set yet, so create it.
        Vue.set(state.printer, payload.key, payload.payload)
      } else {
        Object.keys(payload.payload).forEach((p) => {
          // Leaving the if here, although it should
          // always evaluate true since we never
          // get an update unless something has changed.
          if (
            o[p] !== payload.payload[p]
          ) {
            Vue.set(state.printer[payload.key], p, payload.payload[p])
          }
        })
      }
    } else {
      // I don't think this'd get called.
      if (get(state.printer, payload.key) !== payload.payload) {
        Vue.set(state.printer, payload.key, payload.payload)
      }
    }
  }
}
