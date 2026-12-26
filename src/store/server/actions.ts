import Vue from 'vue'
import { toolheadGrace } from '@/services/recovery/planned-restart'
import type { ActionTree } from 'vuex'
import type { CanbusUuid, Peripherals, ServerInfo, ServerState, ServerThrottledState, ServiceState, SystemInfo } from './types'
import type { RootState } from '../types'
import { SocketActions } from '@/api/socketActions'
import { isWebTransportApiUrl } from '@/services/muon-cloud/origin'
import { Globals } from '@/globals'
import type { AppPushNotification } from '../notifications/types'
import { EventBus } from '@/eventBus'
import i18n from '@/plugins/i18n'
import { gte, valid } from 'semver'
import { cloudState } from '@/services/muon-cloud/state'
import { overTheRadio } from '@/services/muon-ble/link'
import { noteKlipperStopped } from '@/services/control/emergency-stop'

let retryTimeout: number

/** Over Bluetooth, what goes out once the printer's state is on the page: everything the page can be read without. */
let afterState: { run: () => void, timer: number } | null = null
/** A state that never comes holds the rest up no longer than this. */
const STATE_WAIT_MS = 15_000
/** What this person may do here is asked at once: the page's controls wait for it. */
const FIRST_COMPONENTS = ['authorization', 'muon_protection']

/** The large questions wait this long for the first state's answer. */
const FIRST_STATE_WAIT_MS = 1_500
/** Counts the connections and their answers: what waited on an earlier one asks nothing on a later one. */
let connection = 0

function dropWaiting () {
  if (afterState) clearTimeout(afterState.timer)
  afterState = null
}

export const actions: ActionTree<ServerState, RootState> = {
  /**
   * Reset our store
   */
  async reset ({ commit }) {
    connection++
    dropWaiting()
    commit('setReset')
  },

  /** The printer's state is on the page: the rest may use the connection now. */
  async onStateShown () {
    const waiting = afterState
    dropWaiting()
    waiting?.run()
  },

  async resetKlippy ({ commit }) {
    commit('setResetKlippy')
  },

  /**
   * Init moonraker components.
   * During app init, we want to initially init these once, irrelevant
   * of klippy's state. After that, we'd only ever init once more if
   * klippy is connected.
   */
  async initComponents ({ dispatch }, payload) {
    if (
      payload.components &&
      payload.components.length > 0
    ) {
      const componentsToInit: { [index: string]: { name: string; dispatch: string } } = Globals.MOONRAKER_COMPONENTS
      for (const key in componentsToInit) {
        const component = componentsToInit[key]
        if (payload.components.includes(component.name)) {
          dispatch(component.dispatch, undefined, { root: true })
        }
      }
    }
  },

  async checkMoonrakerMinVersion ({ state, dispatch }) {
    const moonrakerVersion = state.info.moonraker_version ?? '?'

    const fullMoonrakerVersion = moonrakerVersion.includes('-')
      ? moonrakerVersion
      : `${moonrakerVersion}-0`

    if (
      valid(fullMoonrakerVersion) &&
      valid(Globals.MOONRAKER_MIN_VERSION) &&
      !gte(fullMoonrakerVersion, Globals.MOONRAKER_MIN_VERSION)
    ) {
      dispatch('notifications/pushNotification', {
        id: `old-moonraker-${moonrakerVersion}`,
        title: 'Moonraker',
        description: i18n.t('app.version.label.old_component_version', { name: 'Moonraker', version: Globals.MOONRAKER_MIN_VERSION }),
        to: '/settings#versions',
        btnText: i18n.t('app.version.btn.view_versions'),
        type: 'warning',
        merge: true
      }, { root: true })
    }
  },

  async checkKlipperMinVersion ({ state, dispatch }) {
    const klipperVersion = state.system_info?.software_version ?? '?'

    const fullKlipperVersion = klipperVersion.includes('-')
      ? klipperVersion
      : `${klipperVersion}-0`

    if (
      valid(klipperVersion) &&
      valid(Globals.KLIPPER_MIN_VERSION) &&
      !gte(fullKlipperVersion, Globals.KLIPPER_MIN_VERSION)
    ) {
      dispatch('notifications/pushNotification', {
        id: `old-klipper-${klipperVersion}`,
        title: 'Klipper',
        description: i18n.t('app.version.label.old_component_version', { name: 'Klipper', version: Globals.KLIPPER_MIN_VERSION }),
        to: '/settings#versions',
        btnText: i18n.t('app.version.btn.view_versions'),
        type: 'warning',
        merge: true
      }, { root: true })
    }
  },

  /**
   * On server info
   */
  async onServerInfo ({ commit, dispatch, state, rootState }, payload: ServerInfo) {
    // This payload should return a list of enabled components
    // and root directories that are available.
    // Once, as it becomes so: this is asked again and again while Klipper is not ready.
    if (payload.klippy_state === 'shutdown' && state.info?.klippy_state !== 'shutdown') noteKlipperStopped()
    const printerId = cloudState.activePrinterId
    if (payload.klippy_state === 'ready' && printerId && overTheRadio(printerId)) {
      // Bluetooth carries a few kilobytes a second: the state first (KAN-13765).
      if (state.info?.klippy_state === 'startup') toolheadGrace(true)
      const first = state.klippy_retries === 0
      commit('setServerInfo', payload)
      commit('setKlippyRetries', 0)
      const mine = ++connection
      // Its answer first, and only then the large questions: the radio sends one after another, and whatever is behind them
      // waits for all of them.
      await Promise.race([
        Promise.resolve(dispatch('printer/onFirstState', undefined, { root: true })).catch(() => {}),
        new Promise(resolve => setTimeout(resolve, FIRST_STATE_WAIT_MS))
      ])
      if (mine !== connection) return
      const only = (which: (name: string) => boolean) => ({ ...payload, components: (payload.components ?? []).filter(which) })
      dispatch('initComponents', only(name => FIRST_COMPONENTS.includes(name)))
      SocketActions.printerObjectsList()
      dropWaiting()
      const run = () => {
        SocketActions.printerInfo()
        SocketActions.serverConfig()
        SocketActions.machineProcStats()
        SocketActions.machineSystemInfo()
        if (first && payload.registered_directories?.includes('config')) SocketActions.serverFilesListRoot('config')
        dispatch('checkMoonrakerMinVersion')
        dispatch('initComponents', only(name => !FIRST_COMPONENTS.includes(name)))
      }
      afterState = { run, timer: window.setTimeout(() => { dispatch('onStateShown') }, STATE_WAIT_MS) }
      return
    }
    SocketActions.printerInfo()
    // KAN-12816: over WebTransport the config is refused to a guest, and only Spoolman's address is needed from it.
    if (!isWebTransportApiUrl(rootState.config?.apiUrl) || payload.components?.includes('spoolman')) SocketActions.serverConfig()
    SocketActions.machineProcStats()
    SocketActions.machineSystemInfo()

    if (payload.klippy_state === 'ready' && state.info?.klippy_state === 'startup') toolheadGrace(true)
    commit('setServerInfo', payload)

    // An M1 registers `config` only in developer mode; otherwise the printer's
    // configuration is the read-only `defaults` root. Asking for a root that
    // isn't there fails with "Failed to build file list, invalid path:
    // config: None", which every fresh printer showed as an error toast. Once
    // per connection: this handler repeats while Klippy is starting.
    if (state.klippy_retries === 0 && payload.registered_directories?.includes('config')) {
      SocketActions.serverFilesListRoot('config')
    }

    dispatch('checkMoonrakerMinVersion')

    if (payload.klippy_state !== 'ready') {
      // If klippy is not connected, we'll continue to
      // retry the init process.
      if (state.klippy_retries === 0) dispatch('initComponents', payload)
      commit('setKlippyRetries', state.klippy_retries + 1)
      clearTimeout(retryTimeout)
      retryTimeout = window.setTimeout(() => {
        SocketActions.serverInfo()
      }, Globals.KLIPPY_RETRY_DELAY)
    } else {
      // If klippy is connected, move on.
      commit('setKlippyRetries', 0)
      dispatch('initComponents', payload)
      SocketActions.printerObjectsList()
    }
  },

  /**
   * Gives us moonrakers configuration./
   */
  async onServerConfig ({ commit }, payload) {
    if (payload.config) {
      commit('setServerConfig', payload.config)
    }
  },

  async onLogsRollOver (_, payload?: { rolled_over?: string[], failed?: Record<string, string> }) {
    if (payload?.failed && Object.keys(payload.failed).length > 0) {
      const message = Object.values(payload.failed)
        .join('\n')

      EventBus.$emit(message, { type: 'error' })
    } else if (payload?.rolled_over && payload.rolled_over.length) {
      const applications = payload.rolled_over
        .map(Vue.$filters.prettyCase)
        .join(', ')
      const message = i18n.tc('app.general.msg.rolledover_logs', 0, { applications })

      EventBus.$emit(message, { type: 'success' })
    }
  },

  async onMachineProcStats ({ commit, dispatch }, payload) {
    if (payload && payload.throttled_state) {
      await dispatch('onMachineThrottledState', payload.throttled_state)
    }
    commit('setMoonrakerStats', payload)

    // Add a chart entry
    if (
      payload.moonraker_stats &&
      'cpu_usage' in payload.moonraker_stats &&
      !Array.isArray(payload.moonraker_stats)
    ) {
      const d = payload.moonraker_stats
      if (d.cpu_usage <= 100) {
        commit('charts/setChartEntry', {
          type: 'moonraker',
          retention: 600,
          data: {
            date: new Date(d.time * 1000),
            load: d.cpu_usage.toFixed(2)
          }
        }, { root: true })
      }
    }
  },

  async onMachineSystemInfo ({ commit, dispatch }, payload: { system_info?: SystemInfo }) {
    commit('setSystemInfo', payload)

    dispatch('checkKlipperMinVersion')
  },

  async onMachinePeripherals ({ commit }, payload: Partial<Peripherals>) {
    commit('setMachinePeripherals', payload)
  },

  async onMachinePeripheralsCanbus ({ commit }, payload: { can_uuids: CanbusUuid[], __request__: any }) {
    const { interface: canbusInterface } = payload.__request__.params

    commit('setMachinePeripheralsCanbus', { canbusInterface, can_uuids: payload.can_uuids })
  },

  async onServiceStateChanged ({ commit }, payload: ServiceState) {
    commit('setServiceState', payload)
  },

  async onMachineThrottledState ({ commit, dispatch, state }, payload: ServerThrottledState) {
    if (payload) {
      // If we have a throttled condition.
      if (payload && payload.flags.length > 0) {
        // Fire notifications.
        payload.flags.forEach((flag) => {
          // Only apply a notification if the flag changed state.
          if (state.throttled_state && !state.throttled_state.flags.includes(flag)) {
            const previousEvent = flag.toLowerCase().startsWith('previously')
            let n: AppPushNotification = {
              id: flag,
              title: flag,
              description: 'This may lead to a throttle condition and result in a failed print',
              to: 'https://www.raspberrypi.com/documentation/computers/raspberry-pi.html#frequency-management-and-thermal-control',
              type: (previousEvent) ? 'info' : 'error',
              snackbar: !previousEvent, // Snackbar only if not a previously encountered event.
              merge: true, // Merge if it was a previously encountered event.
              clear: !previousEvent, // Dont allow the user to clear if it was a previously encountered event.
              noCount: previousEvent // Dont add to the counter if it was a previously encountered event.
            }

            // Add the temperature icon.
            if (
              (flag === 'Temperature Limit Active' || flag === 'Frequency Capped') &&
              state.cpu_temp
            ) {
              n = {
                ...n,
                suffix: `${state.cpu_temp.toFixed(0)}<small>°C</small>`,
                suffixIcon: '$tempError'
              }
            }

            // Not a previous event, adjust the description.
            if (!previousEvent) {
              n = {
                ...n,
                description: 'This may lead to a failed print'
              }
            }

            dispatch('notifications/pushNotification', n, { root: true })
          }
        })
      }

      commit('setMoonrakerStats', { throttled_state: payload })
    }
  }
}
