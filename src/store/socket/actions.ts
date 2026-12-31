import type { ActionTree, Commit } from 'vuex'
import { consola } from 'consola'
import type { SocketState } from './types'
import type { RootState } from '../types'
import { Globals } from '@/globals'
import { SocketActions } from '@/api/socketActions'
import { EventBus } from '@/eventBus'
import { upperFirst, camelCase } from 'lodash-es'
import isKeyOf from '@/util/is-key-of'
import { isProtectedSurface } from '@/store/protection/helpers'
import { applyState as applySetupState } from '@/services/muon-setup/state'
import { noteSetupState, notYetReason, notePrinterNotYet } from '@/services/muon-setup/waiting'
import { isBackgroundMethod, notYetMessage, setupAddressMessage } from '@/services/muon-setup/refused'
import { onUsbJobNotification } from '@/services/usb/state'
import { toolheadGrace } from '@/services/recovery/planned-restart'
import { headStatus } from '@/services/control/safe-move'
import { clearPendingLoadedColour } from '@/services/control/loaded-colour'
import { noteKlipperRefusal } from '@/services/control/hand-queue'
import { resetGates } from '@/services/gates/state'
import { askWhoTheSocketIs, forgetSocket, noteKlipperReady, noteKlipperShutdown } from '@/services/control/emergency-stop'
import { policyRefusedText } from '@/services/managed-transport/refusal'
import { isRefusal } from '@/services/system/restart'
import { updateWayOf } from '@/services/updates/route'

/** Background reads the page makes for itself; Owner-only for a guest, so "not available to you" and no toast. */
export const GUEST_UNAVAILABLE_METHODS = ['server.config', 'server.muon.get_protection', 'machine.update.status']

/** Restart and shut down: over Bluetooth, Muon3D or WebTransport a refusal is said in place ("At the printer or on its Wi-Fi"), not toasted. */
const HOST_POWER_METHODS = ['machine.reboot', 'machine.shutdown']

let retryTimeout: number

export const actions: ActionTree<SocketState, RootState> = {
  /**
   * Reset our store
   */
  async reset ({ commit }) {
    toolheadGrace(false)
    commit('setReset')
  },

  /**
   * ==========================================================================
   * Actions called via the socket client
   * ==========================================================================
   */

  /**
    * Fired when the socket opens.
    */
  async onSocketOpen ({ commit }, payload) {
    commit('setSocketOpen', payload)
    if (payload === true) {
      SocketActions.serverInfo()
      // Any answer to "who are you" from before this open no longer counts.
      forgetSocket()
      SocketActions.identify({
        client_name: Globals.APP_NAME,
        version: `${import.meta.env.VERSION || '0.0.0'}-${import.meta.env.HASH || 'unknown'}`.trim(),
        type: 'web',
        url: Globals.GITHUB_REPO
      })
      // The config root is listed from server/onServerInfo, once the printer
      // has said whether it registers one.
    }
  },

  /**
   * Fired when the socket closes.
   */
  async onSocketClose ({ dispatch, commit }, event: { code?: number, reason?: string, wasClean: boolean }) {
    forgetSocket()
    // Every gate answer was the old connection's; a reconnect asks again.
    resetGates()
    // Whatever the reason, the head position held now is from the old connection.
    headStatus.fresh = false
    // So are the temperatures: not known until the first full state is there again.
    commit('printer/setReadingsStale', true, { root: true })
    clearPendingLoadedColour()
    const modules = ['server', 'protection', 'power', 'webcams', 'jobQueue', 'charts', 'wait', 'gcodePreview']

    if (event.wasClean) {
      // Fluidd closed it, to switch printers or to stop. The next init resets
      // whatever it needs to.
      commit('setSocketConnecting', false)
      commit('setSocketOpen', false)
      return
    }

    // Anything else: a Moonraker restart, a network drop, the printer going
    // away. The socket client is already trying again.
    commit('setReset')
    commit('setSocketConnecting', true)
    await dispatch('reset', modules, { root: true })
  },

  /**
   * Sets state based on if we're attempting to reconnect
   * the socket or not. If we are not, then the user
   * can invoke a forced refresh.
   */
  async onSocketConnecting ({ commit }, payload) {
    commit('setSocketConnecting', payload)
  },

  /**
   * Fired when the socket encounters an error.
   * We might see an error under code 400 for invalid circumstances, like
   * trying to extrude under temp. Should present the user with an error
   * for these cases.
   * Another case might be during a klippy shutdown.
   */
  async onSocketError ({ commit, dispatch, rootState, rootGetters }, payload) {
    // MuonOS SEC-8: a protected surface refused this browser. Let the
    // protection store find out why, and do not toast the update panel's own
    // background status request -- the panel says "protected" in place, and a
    // toast on every poll would say it louder than anything the user did.
    //
    // Only where Moonraker has `muon_protection`: an older image floored
    // `/machine/update` outright, and its refusal is still worth a toast.
    const method: string | undefined = payload.__request__?.method
    // A printer that is new takes only its set-up. Noted here; a background read is silent below, a press says why.
    const reason = notYetReason(payload)
    if (reason) {
      consola.debug('Not before its set-up', method, reason)
      notePrinterNotYet(rootState.config.apiUrl, reason)
    }
    // A printer that cannot say who it is: an emergency stop then says it is not confirmed. No news before one.
    if (method === 'server.muon.identity') return
    // A refresh made in the background (KAN-13309): nobody asked, so nobody is told.
    if (payload.__request__?.quiet) return
    // muon-link's Owner-only policy refusing a read this person may not make (an Open printer's guest is no owner):
    // the feature is "not available to you", not an error. Nothing to toast, and nothing to ask the printer again.
    if (method && GUEST_UNAVAILABLE_METHODS.includes(method) && policyRefusedText(payload.message)) {
      consola.debug('Not available to this user:', method, payload.message)
      return
    }
    if (!reason && method && HOST_POWER_METHODS.includes(method) && isRefusal(payload) && updateWayOf(rootState.config?.apiUrl) !== 'plain') {
      consola.debug('Host power refused over this way:', method)
      return
    }
    // A key nothing has written yet is an answer, not a fault (over HTTP it is a quiet 404).
    if ((method === 'server.database.get_item' || method === 'server.database.delete_item') && payload.code === 404) return
    // The Lighting screen shows a refused LED_MODE change in place, so it is not a toast as well.
    if (method === 'printer.gcode.script' && String(payload.__request__?.params?.script ?? '').startsWith('LED_MODE')) return
    if (method === 'printer.gcode.script' && (String(payload.__request__?.params?.script ?? '').includes('VARIABLE=muon_material_colour') || String(payload.__request__?.params?.script ?? '').startsWith('MUON_SET_FILAMENT'))) {
      clearPendingLoadedColour()
    }
    if (reason) {
      if (!isBackgroundMethod(method)) EventBus.$emit(notYetMessage(reason, rootGetters?.['config/getDisplayName'] || 'The printer'), { type: 'error' })
      return
    }
    if (
      payload.code === 403 &&
      method &&
      rootState.protection?.supported &&
      isProtectedSurface(rootState.protection.status, method)
    ) {
      dispatch('protection/onRefused', undefined, { root: true })
      if (method === 'machine.update.status') return
    }

    // Klipper refusing a hand move or a home ("Move out of range", "Must home axis first"): its reason is shown next to the
    // controls (KAN-2606), in its own words, so it is not also a toast.
    if (method === 'printer.gcode.script' && payload.code >= 400 && payload.code < 500 && payload.__request__?.handMove === true) {
      noteKlipperRefusal(payload.message)
      return
    }

    if (payload.code >= 400 && payload.code < 500) {
      // If our message contains json, we should try to parse it.
      // This is pretty bad, should get moonraker to fix this response.
      let message = ''
      try {
        message = JSON.parse(payload.message.replace(/'/g, '"')).message
      } catch (e) {
        message = payload.message
      }

      EventBus.$emit(setupAddressMessage(message) ?? message, { type: 'error' })
    }
    if (payload.code === 503) {
      // This indicates klippy is non-responsive, or there's a configuration error
      // in klipper. We should retry after the set delay.
      // Restart our startup sequence.

      // Forcefully set the printer in error
      commit('printer/setPrinterInfo', { state: 'error', state_message: payload.message }, { root: true })
      clearTimeout(retryTimeout)
      retryTimeout = window.setTimeout(() => {
        SocketActions.serverInfo()
      }, Globals.KLIPPY_RETRY_DELAY)
    }
  },

  /**
   * Fired when the socket [identifies](https://moonraker.readthedocs.io/en/latest/web_api/#identify-connection).
   * Required for [HTTP-based subscriptions](https://moonraker.readthedocs.io/en/latest/web_api/#subscribe-to-printer-object-status).
   */
  async onConnectionId ({ commit, rootState }, { connection_id }) {
    commit('setConnectionId', connection_id)
    // Signed in and identified: asked now, after every connect, so a stop need not wait for it.
    askWhoTheSocketIs(rootState?.config?.apiUrl)
  },

  async onServerRead ({ dispatch }, payload: {namespace: string, key?: string, value: unknown}) {
    const { namespace, key, value } = payload

    if (isKeyOf(namespace, Globals.MOONRAKER_DB)) {
      const roots = Globals.MOONRAKER_DB[namespace].ROOTS

      const root = key && isKeyOf(key, roots) ? roots[key] : Object.values(roots)[0]

      dispatch(root.dispatch, value, { root: true })
    }
  },

  /**
   * ==========================================================================
   * Automated notifications via socket
   * Note that klipper will send an update every 250ms, if the data CHANGED.
   * This applies per object subscribed - which can add up.
   * ==========================================================================
   */

  async notifyStatusUpdate ({ state, commit, dispatch }, payload) {
    await dispatch('printer/onNotifyStatusUpdate', payload, { root: true })

    if (!state.ready) commit('setSocketReadyState', true)
  },

  async notifyGcodeResponse ({ dispatch }, payload) {
    dispatch('console/onAddConsoleEntry', { message: `${Globals.CONSOLE_RECEIVE_PREFIX}${payload}` }, { root: true })
  },

  /**
   * This is fired when, for example - the service is stopped.
   */
  async notifyKlippyDisconnected (context?: { commit: Commit }) {
    // Klipper restarts unhomed; until it's subscribed again the position held is stale.
    headStatus.fresh = false
    context?.commit('printer/setReadingsStale', true, { root: true })
    clearPendingLoadedColour()
    SocketActions.serverInfo()
  },

  /**
   * This is fired when, for example - an estop is emitted.
   */
  async notifyKlippyShutdown (context?: { commit: Commit }) {
    noteKlipperShutdown()
    headStatus.fresh = false
    context?.commit('printer/setReadingsStale', true, { root: true })
    clearPendingLoadedColour()
    SocketActions.serverInfo()
  },

  async notifyKlippyReady () {
    toolheadGrace(true)
    consola.debug('Klippy Ready')
    noteKlipperReady()
    SocketActions.serverInfo()
  },

  // The printer's USB copy job moved on (KAN-4814).
  async notifyMuonUsbJob (_, payload) {
    onUsbJobNotification(payload)
  },

  async notifyFilelistChanged ({ dispatch }, payload) {
    dispatch('files/notify' + upperFirst(camelCase(payload.action)), payload, { root: true })
  },

  // Next release, remove.
  async notifyMetadataUpdate ({ dispatch }, payload) {
    dispatch('files/onFileMetaData', payload, { root: true })
  },

  async notifyPowerChanged ({ dispatch }, payload) {
    dispatch('power/onStatus', { [payload.device]: payload.status }, { root: true })
  },

  async notifyUpdateResponse ({ dispatch }, payload) {
    dispatch('version/onUpdateResponse', payload, { root: true })
  },

  async notifyUpdateRefreshed ({ dispatch }, payload) {
    dispatch('version/onUpdateStatus', payload, { root: true })
  },

  /**
   * The level was changed at the printer's panel. The notification carries the
   * level but not whether *this* browser has an identity, so ask again.
   */
  async notifyMuonProtectionChanged ({ dispatch }) {
    dispatch('protection/init', undefined, { root: true })
  },

  async notifyHistoryChanged ({ dispatch }, payload) {
    dispatch('history/onHistoryChange', payload, { root: true })
  },

  async notifyCpuThrottled ({ dispatch }, payload) {
    dispatch('server/onMachineThrottledState', payload, { root: true })
  },

  async notifyProcStatUpdate ({ dispatch }, payload) {
    dispatch('server/onMachineProcStats', payload, { root: true })
  },

  async notifyUserCreated ({ dispatch }, payload) {
    dispatch('auth/onUserCreated', payload, { root: true })
  },

  async notifyUserDeleted ({ dispatch }, payload) {
    dispatch('auth/onUserDeleted', payload, { root: true })
  },

  async notifyServiceStateChanged ({ dispatch }, payload) {
    dispatch('server/onServiceStateChanged', payload, { root: true })
  },

  async notifyTimelapseEvent ({ dispatch }, payload) {
    dispatch('timelapse/onEvent', payload, { root: true })
  },

  async notifyAnnouncementUpdate ({ dispatch }, payload) {
    dispatch('announcements/onAnnouncementUpdate', payload, { root: true })
  },

  async notifyAnnouncementDismissed ({ dispatch }, payload) {
    dispatch('announcements/onAnnouncementDismissed', payload, { root: true })
  },

  async notifyAnnouncementWake ({ dispatch }, payload) {
    dispatch('announcements/onAnnouncementWake', payload, { root: true })
  },

  async notifyWebcamsChanged ({ dispatch }, payload) {
    dispatch('webcams/onWebcamsChanged', payload, { root: true })
  },

  async notifySensorUpdate ({ dispatch }, payload) {
    dispatch('sensors/onSensorUpdate', payload, { root: true })
  },

  async notifyJobQueueChanged ({ dispatch }, payload) {
    dispatch('jobQueue/onJobQueueChanged', payload, { root: true })
  },

  async notifyActiveSpoolSet ({ dispatch }, payload) {
    dispatch('spoolman/onActiveSpool', payload, { root: true })
  },

  async notifySpoolmanStatusChanged ({ dispatch }, payload) {
    dispatch('spoolman/onStatusChanged', payload.spoolman_connected, { root: true })
  },

  /**
   * First-run setup changed on the printer. The setup page has its own socket;
   * this feeds the same state to the rest of Fluidd, such as the dashboard's
   * "Finish setup" card.
   */
  async notifyMuonSetupChanged ({ rootState }, payload) {
    applySetupState(payload)
    noteSetupState(rootState.config.apiUrl, payload)
  },

  /**
   * The printer's own screen moved (KAN-4812). Nothing in the store keeps it:
   * the open printer-screen view subscribes to this action and passes it to
   * the framed screen. Declared so the notification is not an unknown action.
   */
  async notifyMuonPanelState () {
    // Read by the open screen's bridge.
  }
}
