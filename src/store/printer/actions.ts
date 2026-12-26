import { ConnectTiming } from '@/services/muon-ble/timing'
import type { ActionTree } from 'vuex'
import type { PrinterState } from './types'
import type { RootState } from '../types'
import { handlePrintStateChange, handleCurrentFileChange, handleExcludeObjectChange, handleTrinamicDriversChange } from '../helpers'
import { handleAddChartEntry, handleSystemStatsChange, handleMcuStatsChange } from '../chart_helpers'
import { SocketActions } from '@/api/socketActions'
import { Globals } from '@/globals'
import { consola } from 'consola'
import type { DiagnosticsCardContainer } from '@/store/diagnostics/types'
import sandboxedEval, { SupersededError, dropSandbox } from '@/plugins/sandboxedEval'
import { headStatus } from '@/services/control/safe-move'
import { clearPendingLoadedColour, pendingLoadedColour } from '@/services/control/loaded-colour'
import { savedMaterialColour } from '@/services/control/model'
import { httpClientActions } from '@/api/httpClientActions'
import { cloudState } from '@/services/muon-cloud/state'
import { bluetoothCarrying, overTheRadio } from '@/services/muon-ble/link'
import { subscribeLean, fetchHeavyFields, bluetoothSettings, COMMANDS_QUERY } from '@/services/muon-ble/lean-subscribe'
import { takeFirstState } from '@/services/muon-ble/first-state'

/**
 * Over Bluetooth: the printer whose held-back heavy fields are still to fetch once its subscribe
 * answers, and the subscription it belongs to (KAN-9668). `subscription` counts every object list
 * the page subscribes from; an answer that arrives after a newer one began (a reconnect, a route
 * change) belongs to a socket that is gone, and is dropped.
 */
let heavyFieldsFor: { printerId: string, subscription: number } | null = null
let subscription = 0

/** A Moonraker GET's `result`, or null when it fails: the page goes on without it. */
async function getResult (path: string): Promise<unknown> {
  try {
    return (await httpClientActions.get<{ result: unknown }>(path, { timeout: BLUETOOTH_FETCH_TIMEOUT_MS })).data.result
  } catch (error) {
    consola.debug(`[bluetooth] ${path} not fetched`, error)
    return null
  }
}

/** Long enough for ~310 KB at Bluetooth speed; a stalled stream must not hang the fetch forever. */
const BLUETOOTH_FETCH_TIMEOUT_MS = 180_000

async function queryStatus (path: string) {
  const response = await httpClientActions.get<{ result: { status: Record<string, Record<string, unknown>> } }>(path, { timeout: BLUETOOTH_FETCH_TIMEOUT_MS })
  return response.data.result.status
}

// let retryTimeout: number

let lastDiagnosticsAt = 0

export const actions: ActionTree<PrinterState, RootState> = {
  /**
   * Reset our store
   */
  async reset ({ commit }) {
    clearPendingLoadedColour()
    commit('setReset')
  },

  /**
   * Printer Info
   */
  async onPrinterInfo ({ commit }, payload) {
    commit('setPrinterInfo', payload)
  },

  /**
   * Query endstops
   */
  async onQueryEndstops ({ commit }, payload) {
    commit('setQueryEndstops', payload)
  },

  /**
   * Print cancelled confirmation.
   * Fires as a part of a socket action.
   */
  async onPrintCancel () {
    consola.debug('Print Cancelled')
  },

  /**
   * Print paused confirmation.
   * Fires as a part of a socket action.
   */
  async onPrintPause () {
    consola.debug('Print Paused')
  },

  /**
   * Print resumed confirmation.
   * Fires as a part of a socket action.
   */
  async onPrintResume () {
    consola.debug('Print Resumed')
  },

  /**
   * Print start confirmation.
   * Fires as a watch on a printer state change.
   */
  async onPrintStart (_, payload) {
    consola.debug('Print start detected', payload)
  },

  /**
   * Print end confirmation.
   * Fires as a watch on a printer state change.
   */
  async onPrintEnd (_, payload) {
    consola.debug('Print end detected', payload)
  },

  /**
   * ==========================================================================
   *  Non specific socket requests
   * ==========================================================================
   */

  /**
   * Over Bluetooth, the few values asked for ahead of the full state (first-state.ts), shown until that is there. They are
   * no live updates: nothing is accepted because of them, and the head's position stays unknown.
   */
  async onFirstState ({ rootState, commit }) {
    const printerId = cloudState.activePrinterId
    const first = printerId ? await takeFirstState(printerId) : null
    // The full state came first, or the page has moved on.
    if (!first || rootState.socket.acceptingNotifications || cloudState.activePrinterId !== printerId) return
    handleCurrentFileChange(first, rootState, commit)
    for (const key in first) commit('setSocketNotify', { key, payload: first[key] })
  },

  /**
   * Stores the printers object list.
   */
  async onPrinterObjectsList ({ commit }, payload) {
    // Given our object list, subscribe to any data we'd want constant updates for
    // and prepopulate our store.
    let intendedSubscriptions = {}
    payload.objects.forEach((k: string) => {
      if (!k.includes('menu')) {
        intendedSubscriptions = { ...intendedSubscriptions, [k]: null }
      }
      let key = k
      if (k.includes(' ')) key = key.replace(' ', '.')
      commit('setPrinterObjectList', key)
    })

    // Over Bluetooth, a lean subscription: the full one's first answer (~330 KB) would hold
    // Moonraker's ping past its timeout, and the socket would close before it was through (KAN-9668).
    const current = ++subscription
    const printerId = cloudState.activePrinterId
    if (printerId && overTheRadio(printerId)) {
      heavyFieldsFor = { printerId, subscription: current }
      bluetoothSettings.pending = true
      await subscribeLean(Object.keys(intendedSubscriptions), {
        query: queryStatus,
        // A newer object list (a reconnect, a route change) owns the socket now: its subscription stands.
        subscribe: objects => { if (current === subscription) SocketActions.printerObjectsSubscribe(objects) }
      })
      return
    }
    // bluetoothSettings.pending stays as it is until this full subscription's answer, settings and
    // all, lands (onPrinterObjectsSubscribe): a switch from Bluetooth leaves no window on defaults.
    heavyFieldsFor = null
    SocketActions.printerObjectsSubscribe(intendedSubscriptions)
  },

  async onPrinterObjectsSubscribe ({ commit, dispatch }, payload) {
    // Initial printer status
    const active = cloudState.activePrinterId
    if (active && payload.status) ConnectTiming.firstStatus(active, bluetoothCarrying(active))
    const status = payload.status

    if ('screws_tilt_adjust' in status) {
      status.screws_tilt_adjust = {}
    }

    if ('toolhead' in status) {
      if ('max_accel_to_decel' in status.toolhead) {
        status.toolhead.minimum_cruise_ratio = null
      } else {
        status.toolhead.max_accel_to_decel = null
      }
    }

    // Accept notifications, and commit the first subscribe.
    commit('socket/setAcceptNotifications', true, { root: true })
    await dispatch('onNotifyStatusUpdate', status)
    // The readings are this connection's from here (heatOf).
    commit('setReadingsStale', false)
    // The head position Control holds is now this connection's (safe-move.ts).
    headStatus.fresh = true
    clearPendingLoadedColour()
    // What waited behind the state on a slow connection.
    dispatch('server/onStateShown', undefined, { root: true })

    SocketActions.serverGcodeStore()
    const lean = heavyFieldsFor
    // A lean answer for a socket a newer subscription has replaced: the newer one fetches its own.
    if (lean && lean.subscription !== subscription) return
    if (!lean) {
      // Never the large answers on a Bluetooth socket, even for an answer this page can't place.
      const printerId = cloudState.activePrinterId
      if (printerId && overTheRadio(printerId)) {
        await dispatch('charts/initTempStore', {}, { root: true })
        return
      }
      // A full subscription: the printer's settings came with it.
      bluetoothSettings.pending = false
      SocketActions.printerGcodeHelp()
      SocketActions.serverTemperatureStore()
      return
    }

    // Over Bluetooth, the large answers come over HTTP, each on a stream of its own, so none sits in
    // front of the socket's ping (KAN-9668): configfile's config and settings and the G-code list
    // (~310 KB) and the G-code help (~20 KB). The temperature history (~160 KB) is not fetched at all:
    // the charts start empty and fill from live readings, so the link is busy for a third less time
    // after each connect (Jack, Newt, 10 Dec: the one drop came while these were still loading).
    heavyFieldsFor = null
    await dispatch('charts/initTempStore', {}, { root: true })
    const stillHere = () => subscription === lean.subscription && cloudState.activePrinterId === lean.printerId
    const commands = await fetchHeavyFields({ query: queryStatus }, undefined, undefined, COMMANDS_QUERY)
    if (commands && stillHere()) await dispatch('onNotifyStatusUpdate', commands)
    if (!stillHere()) return
    const heavy = await fetchHeavyFields({ query: queryStatus })
    if (heavy && stillHere()) {
      await dispatch('onNotifyStatusUpdate', heavy)
      bluetoothSettings.pending = false
    }
    const help = await getResult('/printer/gcode/help')
    if (help && stillHere()) await dispatch('console/onGcodeHelp', help, { root: true })
  },

  /**
   * ==========================================================================
   * Automated notifications via socket
   * Note that klipper will send an update every 250ms, if the data CHANGED.
   * This applies per object subscribed - which can add up.
   * ==========================================================================
   */

  /** Automated notify events via socket */
  async onNotifyStatusUpdate ({ rootState, commit, getters, dispatch }, payload) {
    // TODO: We potentially get many updates here.
    // Consider caching the updates and sending them every <interval>.
    // We don't want to miss an update - but also don't need all of them
    // so quickly.

    // Do NOT accept notification updates until our subscribe comes back.
    // This is because moonraker currently sends notification updates
    // prior to subscribing on browser refresh.
    if (payload && rootState.socket.acceptingNotifications) {
      // Detect a printing state change.
      // We do this prior to commiting the notify so we can
      // compare the before and after.
      handleCurrentFileChange(payload, rootState, commit)
      handlePrintStateChange(payload, rootState, dispatch)
      handleExcludeObjectChange(payload, rootState, dispatch)
      handleSystemStatsChange(payload, rootState, commit)
      handleMcuStatsChange(payload, rootState, commit)
      handleTrinamicDriversChange(payload, rootState, dispatch, getters)

      for (const key in payload) {
        const val = payload[key]
        // Commit the value.
        commit('setSocketNotify', { key, payload: val })
      }

      if ('save_variables' in payload && pendingLoadedColour.colour !== null) {
        const vars = payload.save_variables?.variables ?? rootState.printer.printer?.save_variables?.variables
        if (savedMaterialColour(vars) !== pendingLoadedColour.baseline) {
          clearPendingLoadedColour()
        }
      }

      // Add a temp chart entry
      const rootStateServerConfig = rootState.server.config
      const retention =
        rootStateServerConfig?.data_store?.temperature_store_size ??
        rootStateServerConfig?.server?.temperature_store_size ??
        Globals.CHART_HISTORY_RETENTION
      handleAddChartEntry(retention, rootState, commit)
      dispatch('onDiagnosticsMetricsUpdate')
    }
  },

  async onFastNotifyStatusUpdate ({ rootState, commit, dispatch }, payload) {
    // Do NOT accept updates until our subscribe comes back.
    // This is because moonraker currently sends notification updates
    // prior to subscribing on browser refresh.
    if (payload && rootState.socket.acceptingNotifications) {
      commit('setSocketNotify', payload)
      dispatch('onDiagnosticsMetricsUpdate')
    }
  },

  async onDiagnosticsMetricsUpdate ({ rootState, commit, rootGetters }) {
    // No collector runs while Diagnostics is off or the tab is in the background (KAN-11324): nobody is watching, a
    // failing sandbox would keep rebuilding, and a hostile collector's timers stop with its frame.
    if (!rootState.config.uiSettings.general.enableDiagnostics || document.hidden) {
      dropSandbox('metrics')
      return
    }
    // The collectors stringify the whole printer object: at most once a second.
    const now = Date.now()
    if (now - lastDiagnosticsAt < 1000) return
    lastDiagnosticsAt = now
    const layout = rootState.layout.layouts.diagnostics as DiagnosticsCardContainer
    const metrics = Object.values(layout)
      .flat()
      .map(card => card.axes)
      .flat()
      .filter(axis => axis.enabled)
      .map(axis => axis.metrics)
      .flat()

    const collectors = Array.from(new Set(metrics.map(metric => metric.collector)))
    let data: Record<string, unknown>

    try {
      // A plain JSON copy: structured data for the sandbox, never code built from it (KAN-11324).
      const printer = JSON.parse(JSON.stringify(rootState.printer.printer))
      const outcomes = await sandboxedEval('metrics', printer, collectors)
      data = Object.fromEntries(collectors.map((collector, i) => {
        const outcome = outcomes[i]
        return [collector, outcome.ok ? outcome.value : outcome.error]
      }))
    } catch (err) {
      if (err instanceof SupersededError) return
      data = Object.fromEntries(collectors.map(collector => [collector, (err instanceof Error && err.message) || 'Unknown Error']))
    }

    data.date = new Date()

    commit('charts/setChartEntry', {
      type: 'diagnostics',
      retention: rootGetters['charts/getChartRetention'],
      data
    }, { root: true })
  }
}
