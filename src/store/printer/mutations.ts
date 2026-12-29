import Vue from 'vue'
import { heaterHistory, isHeaterKey } from '@/services/heater'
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
    // A subscription merges into retained objects. Wait for BOTH fields, even if
    // the new value is identical to the old one, before calling a heater live.
    if (stale) {
      const keys = Object.keys(state.printer).filter(isHeaterKey)
      Vue.set(state.printer, 'pendingHeaterFields', Object.fromEntries(keys.map(key => [key, ['temperature', 'target']])))
    } else {
      for (const key of Object.keys(state.printer).filter(isHeaterKey)) {
        if (!state.printer.pendingHeaterFields?.[key]) heaterHistory(state.printer).read(key, state.printer[key])
      }
    }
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
          const value = payload.payload[p]
          if (o[p] !== value) {
            // Moonraker replaces these tables in full. Keep the field reactive without observing every section.
            const table = (payload.key === 'configfile' && (p === 'settings' || p === 'config')) ||
              (payload.key === 'gcode' && p === 'commands')
            const snapshot = table && value && typeof value === 'object' && !Array.isArray(value)
            Vue.set(state.printer[payload.key], p, snapshot ? Object.freeze({ ...value }) : value)
          }
        })
      }
      // Keep the warning across page changes, even when no heater view is mounted.
      if (isHeaterKey(payload.key)) {
        const pending: string[] | undefined = state.printer.pendingHeaterFields?.[payload.key]
        if (pending) {
          const missing = pending.filter(field => !(field in payload.payload))
          if (missing.length) {
            Vue.set(state.printer.pendingHeaterFields, payload.key, missing)
            return
          }
          Vue.delete(state.printer.pendingHeaterFields, payload.key)
        }
        if (!state.printer.readingsStale) heaterHistory(state.printer).read(payload.key, state.printer[payload.key])
      }
    } else {
      // I don't think this'd get called.
      if (get(state.printer, payload.key) !== payload.payload) {
        Vue.set(state.printer, payload.key, payload.payload)
      }
    }
  }
}
