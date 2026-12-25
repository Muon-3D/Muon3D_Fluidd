import { withDefaultMaterials } from './default-materials'
import type { GetterTree } from 'vuex'
import type { ConfigState, TemperaturePreset } from './types'
import type { RootState } from '../types'
import type { Heater, Fan } from '../printer/types'
import type { AppTableHeader } from '@/types'
import type { AppTablePartialHeader } from '@/types/tableheaders'
import type { MoonrakerRootFile } from '../files/types'
import md5 from 'md5'
import { isWebTransportApiUrl } from '@/services/muon-cloud/origin'
import { localSession } from '@/services/muon-cloud/local-session'
import { Globals } from '@/globals'

export const getters: GetterTree<ConfigState, RootState> = {
  /**
   * The name to show for this printer. The stock default instance name is
   * Fluidd's client name and identifies nothing, so fall back to the
   * printer's hostname, then the product name.
   */
  getDisplayName: (state, getters, rootState): string => {
    const raw: unknown = state.uiSettings.general.instanceName
    const name = (typeof raw === 'string' ? raw : '').trim()
    if (name && name !== Globals.APP_NAME) return name

    const hostname = rootState.printer.printer.info?.hostname as string | undefined

    return hostname || Globals.PRODUCT_NAME
  },

  getCurrentInstance: (state) => {
    // KAN-9628: a printer open over WebTransport is never saved: it is the live session. Read by the session's id, so
    // one printer is never taken for another at the same placeholder address (a queued file, a recovery, the slicer).
    if (isWebTransportApiUrl(state.apiUrl) && localSession.instance?.apiUrl === state.apiUrl) return localSession.instance
    const open = state.instances.find(instance => instance.active)
    // KAN-13412: the saved entry may be without a key until the person has said which printer it is. The one that is open
    // has said who it is: that is the session's to know, and is not saved.
    const live = localSession.instance
    const id = live?.endpointId ?? live?.learnedId
    return open && !open.endpointId && id && live?.apiUrl === state.apiUrl && open.apiUrl === state.apiUrl ? { ...open, endpointId: id } : open
  },

  getInstances: (state) => {
    const instances = [
      ...state.instances,
      ...state.lanInstances.filter(discovered =>
        !state.instances.some(known => known.apiUrl === discovered.apiUrl)
      )
    ].sort((a, b) =>
      a.active
        ? -1
        : (b.active ? 1 : String(a.name ?? '').localeCompare(String(b.name ?? '')))
    )
    return instances
  },

  getHostConfig: (state) => {
    return state.hostConfig
  },

  // Charts measure and draw text themselves, so they are told the UI font.
  getChartFontFamily: (state): string => {
    return state.uiSettings.theme.style === 'glass'
      ? Globals.CHART_FONT_FAMILY_GLASS
      : Globals.CHART_FONT_FAMILY
  },

  /**
   * Return temp presets. Ensure we only return a preset
   * for a known heater or fan, incase things change
   * after a preset has been saved.
   */
  getTempPresets: (state, getters, rootState, rootGetters) => {
    const originalPresets: TemperaturePreset[] = withDefaultMaterials(state.uiSettings.dashboard.tempPresets ?? [])
    const presets: TemperaturePreset[] = []
    const heaters = rootGetters['printer/getHeaters']
    const fans = rootGetters['printer/getOutputs'](['temperature_fan'])

    originalPresets.forEach((originalPreset: TemperaturePreset) => {
      const preset: TemperaturePreset = {
        ...originalPreset,
        values: {}
      }
      // Loop through the preset and ensure that;
      // a) a given heater and fan exists and;
      // b) unknown heaters and fans are removed.
      // For items added to an existing preset, default them to disabled.
      heaters.forEach((heater: Heater) => {
        if (originalPreset.values[heater.name]) {
          preset.values[heater.name] = { ...originalPreset.values[heater.name] }
        } else {
          preset.values[heater.name] = { value: 0, type: 'heater', active: false }
        }
      })
      fans.forEach((fan: Fan) => {
        if (originalPreset.values[fan.name]) {
          preset.values[fan.name] = { ...originalPreset.values[fan.name] }
        } else {
          preset.values[fan.name] = { value: 0, type: 'fan', active: false }
        }
      })

      presets.push(preset)
    })

    return presets.sort((a, b) => {
      return a.name.localeCompare(b.name)
    })
  },

  getCustomThemeFile: (state, getters, rootState, rootGetters) => (filename: string, extensions: string[]) => {
    const files = rootGetters['files/getRootFiles']('config') as MoonrakerRootFile[] | undefined

    if (files) {
      for (const extension of extensions) {
        const path = `.fluidd-theme/${filename}${extension}`

        if (files.some(f => f.path === path)) {
          return path
        }
      }
    }
  },

  getMergedTableHeaders: (state, getters) => (headers: AppTableHeader[], key: string) => {
    const configured: AppTablePartialHeader[] = getters.getConfiguredTableHeaders(key)
    if (!configured) {
      return headers
    }
    const merged: AppTableHeader[] = []
    headers.forEach(header => {
      const keyBy = (header.key)
        ? 'key'
        : 'value'

      const o = {
        visible: true,
        configurable: false,
        ...header,
        ...configured.find(p => p[keyBy] === header[keyBy])
      }

      merged.push(o)
    })
    return merged
  },

  getConfiguredTableHeaders: (state) => (key: string) => {
    return state.uiSettings.tableHeaders[key]
  },

  getTokenKeys: (state) => {
    // mDNS rows are unauthenticated network input.  Their hostname cannot
    // attest to the resolved address, so a discovered endpoint may only reuse
    // credentials previously stored for that exact endpoint.  Saved instances
    // retain their stable user-configured key.
    const identity = state.discovered ? state.apiUrl : (state.authKey || state.apiUrl)
    const hash = (identity) ? md5(identity) : ''
    return {
      'user-token': `user-token-${hash}`,
      'refresh-token': `refresh-token-${hash}`
    }
  }
}
