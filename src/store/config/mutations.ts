import Vue from 'vue'
import type { MutationTree } from 'vuex'
import type { ThemeMode, ConfigState, UiSettings, SaveByPath, InstanceConfig, InitConfig, UiStyle, PersonalSettings } from './types'
import { defaultState } from './state'
import { Globals } from '@/globals'
import { cloneDeep, mergeWith, set } from 'lodash-es'
import { v4 as uuidv4 } from 'uuid'
import type { AppTableHeader } from '@/types'
import type { AppTablePartialHeader } from '@/types/tableheaders'
import type { FileFilterType } from '../files/types'
import consola from 'consola'
import { DEFAULT_UI_STYLE } from '@/util/ui-style'
import { migrateLegacyAnimations } from '@/services/m1-3d/device-settings'

export const mutations: MutationTree<ConfigState> = {
  /**
   * Reset state
   *
   * The host config is the deploy's config.json, not session state: it survives the reset, so the blacklist
   * (and with it controlHomeV3 and ownEndpoint) is not blank while appInit loads the rest again (KAN-9452).
   */
  setReset (state) {
    const hostConfig = state.hostConfig
    Object.assign(state, defaultState(), { hostConfig })
  },

  /**
   * Inits UI settings from the db
   */
  setInitUiSettings (state, payload: Partial<UiSettings>) {
    state.uiSettingsLoaded = true
    if (payload) {
      if (payload.theme) {
        // check for legacy theme color
        if (
          payload.theme.color == null &&
          'currentTheme' in payload.theme &&
          typeof payload.theme.currentTheme === 'object' &&
          payload.theme.currentTheme != null &&
          'primary' in payload.theme.currentTheme &&
          typeof payload.theme.currentTheme.primary === 'string'
        ) {
          consola.debug('Converting legacy theme color')

          payload.theme.color = payload.theme.currentTheme.primary

          delete payload.theme.currentTheme
        }

        const logoSrc = payload.theme.logo?.src

        if (logoSrc?.startsWith('/')) {
          payload.theme.logo.src = logoSrc.substring(1)
        }

        // Glass is the only style. A theme saved before styles existed has
        // none, and one saved as 'flat' (retired) reads as glass too.
        payload.theme.style = DEFAULT_UI_STYLE
      }

      migrateLegacyAnimations(payload.gcodePreview?.showAnimations)

      const mergedSettings = mergeWith(
        cloneDeep(state.uiSettings),
        payload,
        (dest, src) => Array.isArray(dest) ? src : undefined
      )

      Vue.set(state, 'uiSettings', mergedSettings)
      // The printer-wide values are read again from what just loaded.
      state.sharedPersonal = null
    }
  },

  setPersonalKey (state, payload: string | null) {
    state.personalKey = payload
  },

  setSharedPersonal (state, payload: PersonalSettings | null) {
    state.sharedPersonal = payload
  },

  /** `mode` is not in the default theme, so it needs Vue.set to be reactive (the Appearance picker reads it). */
  setThemeMode (state, mode: ThemeMode) {
    Vue.set(state.uiSettings.theme, 'mode', mode)
  },

  /** The personal settings in effect: someone's own over the printer's. */
  setPersonalValues (state, payload: Required<PersonalSettings>) {
    Object.assign(state.uiSettings.theme, payload.theme)
    Object.assign(state.uiSettings.general, payload.general)
  },

  /**
   * Sets the API and Socket URLS on first load and
   * ensure the instance is configured in local storage
   */
  // The style restored from this browser, until the printer's settings load.
  setRestoredUiStyle (state, payload: UiStyle) {
    state.uiSettings.theme.style = payload
  },

  setInitApiConfig (state, payload) {
    state.apiUrl = payload.apiUrl
    state.socketUrl = payload.socketUrl
    state.authKey = payload.authKey || ''
    state.discovered = payload.discovered === true
    if (payload.name && payload.name !== '') state.uiSettings.general.instanceName = payload.name
  },

  setInitHostConfig (state, payload) {
    state.hostConfig.blacklist = payload.blacklist
    state.hostConfig.endpoints = payload.endpoints
    state.hostConfig.hosted = payload.hosted
    state.hostConfig.themePresets = payload.themePresets
  },

  setSaveInstance (state, instance: InstanceConfig) {
    const instances: InstanceConfig[] = JSON.parse(localStorage.getItem(Globals.LOCAL_INSTANCES_STORAGE_KEY) ?? '[]')
    const id = instance.endpointId?.toLowerCase()
    if (instances.some(saved => id && saved.endpointId
      ? saved.endpointId.toLowerCase() === id
      : saved.apiUrl === instance.apiUrl)) return
    instances.push({ ...instance, active: false })
    localStorage.setItem(Globals.LOCAL_INSTANCES_STORAGE_KEY, JSON.stringify(instances))
    Vue.set(state, 'instances', instances)
  },

  setInitInstances (state, payload: InitConfig) {
    let instances: InstanceConfig[] = []
    const apiConfig = payload.apiConfig
    // const uiSettings = payload.uiSettings
    const uiSettings = state.uiSettings
    if (Globals.LOCAL_INSTANCES_STORAGE_KEY in localStorage) {
      instances = JSON.parse(localStorage[Globals.LOCAL_INSTANCES_STORAGE_KEY])
    }

    if (apiConfig && 'temporary' in apiConfig && apiConfig.temporary) {
      // The previous active printer remains the startup choice, but is no longer live.
      Vue.set(state, 'instances', instances.map(i => ({ ...i, active: false })))
      return
    }

    // KAN-9809: two printers saved at one address (two laptop hotspots) are told apart by their id: the one that opened
    // is the entry at that address with its id, else one with no id yet; never another printer's entry.
    const wantId = (apiConfig as InstanceConfig | undefined)?.endpointId?.toLowerCase()
    const here = (instance: InstanceConfig) => instance.apiUrl === payload.apiConfig.apiUrl
    let i = wantId ? instances.findIndex((instance: InstanceConfig) => here(instance) && instance.endpointId?.toLowerCase() === wantId) : -1
    if (i === -1) i = instances.findIndex((instance: InstanceConfig) => here(instance) && (!wantId || !instance.endpointId))
    if (i === -1) {
      if (
        (uiSettings || uiSettings === null) &&
        (apiConfig && apiConfig.apiUrl !== '' && apiConfig.socketUrl !== '')
      ) {
        // Ensures we only add instances we've had a successful connection to.
        instances.forEach(instance => { instance.active = false })
        instances.push({ ...apiConfig, active: true, name: state.uiSettings.general.instanceName })
      }
    } else {
      instances.forEach((instance, index) => {
        instance.active = (index === i)
        if (index === i && instance.name !== '') {
          instance.name = state.uiSettings.general.instanceName
        }
      })
    }
    localStorage.setItem(Globals.LOCAL_INSTANCES_STORAGE_KEY, JSON.stringify(instances))
    Vue.set(state, 'instances', instances)
  },

  // A discovered printer can be saved without changing the active connection.
  setSaveNearbyInstance (state, printer: InstanceConfig) {
    const stored: InstanceConfig[] = JSON.parse(localStorage.getItem(Globals.LOCAL_INSTANCES_STORAGE_KEY) ?? '[]')
    const same = (item: InstanceConfig) => printer.endpointId && item.endpointId
      ? printer.endpointId.toLowerCase() === item.endpointId.toLowerCase()
      : printer.apiUrl === item.apiUrl
    if (state.instances.some(same)) return
    const instance = stored.find(same) ?? { ...printer, active: false }
    if (!stored.includes(instance)) {
      localStorage.setItem(Globals.LOCAL_INSTANCES_STORAGE_KEY, JSON.stringify([...stored, instance]))
    }
    Vue.set(state, 'instances', [...state.instances, instance])
  },

  setLocalGroup (state, { saved, accountId, group }: { saved: InstanceConfig[], accountId: string, group: string }) {
    // Update every saved address of this printer together, preserving other accounts and the startup selection.
    const update = (instances: InstanceConfig[]) => instances.map(instance => {
      if (!saved.some(s => s.apiUrl === instance.apiUrl &&
        s.endpointId?.toLowerCase() === instance.endpointId?.toLowerCase())) return instance
      const localGroups = { ...instance.localGroups }
      if (group === 'ungrouped') delete localGroups[accountId]
      else localGroups[accountId] = group
      return { ...instance, localGroups }
    })
    const stored = JSON.parse(localStorage.getItem(Globals.LOCAL_INSTANCES_STORAGE_KEY) ?? '[]')
    localStorage.setItem(Globals.LOCAL_INSTANCES_STORAGE_KEY, JSON.stringify(update(stored)))
    Vue.set(state, 'instances', update(state.instances))
  },

  setLanInstances (state, payload: InstanceConfig[]) {
    Vue.set(state, 'lanInstances', payload)
  },

  setUpdateInstanceName (state, payload) {
    // `sameAs` (KAN-9809): the EndpointId the entry being changed holds now, '' for none. With it, only that entry at the
    // address is changed: two printers saved at one address are two entries.
    const { sameAs, ...changes } = payload
    const index = state.instances.findIndex(instance => instance.apiUrl === changes.apiUrl &&
      (sameAs === undefined || (instance.endpointId ?? '').toLowerCase() === String(sameAs).toLowerCase()))
    if (index > -1) {
      const instance = state.instances[index]
      Vue.set(state.instances, index, { ...instance, ...changes })
    }
    localStorage.setItem(Globals.LOCAL_INSTANCES_STORAGE_KEY, JSON.stringify(state.instances))
  },

  /**
   * A saved printer answered somewhere else, or said who it is: keep its new
   * address and its EndpointId. `payload.apiUrl` is the address it was saved at.
   */
  setRelocateInstance (state, payload: { apiUrl: string, changes: Partial<InstanceConfig>, sameAs?: string }) {
    // `sameAs` (KAN-9809): the EndpointId the entry being changed holds now, '' for none. With it, only that entry at the
    // address is changed: two printers saved at one address are two entries. Without it, the first at the address, as before.
    const want = payload.sameAs === undefined ? undefined : payload.sameAs.toLowerCase()
    const index = state.instances.findIndex(instance => instance.apiUrl === payload.apiUrl &&
      (want === undefined || (instance.endpointId ?? '').toLowerCase() === want))
    if (index < 0) return
    const mover = state.instances[index]
    const moved = payload.changes.apiUrl
    const endpointId = (payload.changes.endpointId ?? mover.endpointId ?? '').toLowerCase()
    // Entries already at the new address. One for this same printer (or an old one with no id) is a duplicate; one for
    // another printer is a valid neighbour (two printers can share an address, KAN-9809) and is never removed.
    const here = moved && moved !== payload.apiUrl
      ? state.instances.filter(i => i !== mover && i.apiUrl === moved)
      : []
    const duplicate = here.some(i => !i.endpointId || i.endpointId.toLowerCase() === endpointId)
    if (!duplicate) {
      Vue.set(state.instances, index, { ...mover, ...payload.changes })
    } else if (!mover.active) {
      // The new address is saved already, for this same printer: drop the duplicate.
      state.instances.splice(index, 1)
    } else {
      // Fluidd is connected through this entry: leave both until it is not.
      return
    }
    localStorage.setItem(Globals.LOCAL_INSTANCES_STORAGE_KEY, JSON.stringify(state.instances))
  },

  setRemoveInstance (state, payload) {
    const instances = state.instances
    // KAN-9809: an entry is removed by its address and its id (none = none): Smew's removal never takes Newt, saved at
    // the same address, and an entry with no id never takes one that has an id.
    const id = typeof payload.endpointId === 'string' ? payload.endpointId.toLowerCase() : ''
    const i = instances.findIndex((instance: InstanceConfig) => instance.apiUrl === payload.apiUrl &&
      (instance.endpointId ?? '').toLowerCase() === id)
    if (i >= 0) {
      instances.splice(i, 1)
      Vue.set(state, 'instances', instances)
      localStorage.setItem(Globals.LOCAL_INSTANCES_STORAGE_KEY, JSON.stringify(instances))
    }
  },

  /**
   * This should only be used on properties that have a default state in the store
   * otherwise they will not be reactive.
   */
  setSaveByPath (state, payload: SaveByPath) {
    set(state, payload.path, payload.value)
  },

  /**
   * Update / Add a temperature preset
   */
  setPreset (state, payload) {
    if (payload.id === -1) {
      payload.id = uuidv4()
      state.uiSettings.dashboard.tempPresets.push(payload)
    } else {
      const i = state.uiSettings.dashboard.tempPresets.findIndex(preset => preset.id === payload.id)
      if (i >= 0) {
        Vue.set(state.uiSettings.dashboard.tempPresets, i, payload)
      } else {
        // A default the store added back is written the first time it changes.
        state.uiSettings.dashboard.tempPresets.push(payload)
      }
    }
  },

  /**
   * Remove a preset
   */
  setRemovePreset (state, payload) {
    const i = state.uiSettings.dashboard.tempPresets.findIndex(preset => preset.id === payload.id)
    // splice(-1, 1) would remove the last preset: a preset that is not there removes nothing.
    if (i >= 0) state.uiSettings.dashboard.tempPresets.splice(i, 1)
  },

  setFileSystemActiveFilters (state, payload: { root: string, value: FileFilterType[] }) {
    Vue.set(state.uiSettings.fileSystem.activeFilters, payload.root, payload.value)
  },

  setFileSystemSortBy (state, payload: { root: string, value: string | null }) {
    Vue.set(state.uiSettings.fileSystem.sortBy, payload.root, payload.value)
  },

  setFileSystemSortDesc (state, payload: { root: string, value: boolean | null }) {
    Vue.set(state.uiSettings.fileSystem.sortDesc, payload.root, payload.value)
  },

  setContainerColumnCount (state, payload: number) {
    state.containerColumnCount = payload
  },

  /**
   * Toggle a tables header state based on its name and key.
   */
  setUpdateHeader (state, payload: { name: string; header: AppTableHeader }) {
    const header = payload.header
    const keyBy = (header.key)
      ? 'key'
      : 'value'

    const key = header[keyBy]
    const headers: AppTablePartialHeader[] = state.uiSettings.tableHeaders[payload.name]

    if (headers) {
      const i = headers.findIndex(item => {
        return item[keyBy] === key
      })
      if (i >= 0) {
        Vue.set(headers, i, {
          ...headers[i],
          visible: header.visible
        })
      } else {
        const o: AppTablePartialHeader = {
          value: header.value,
          visible: header.visible
        }
        if (keyBy === 'key') o.key = header.key
        headers.push(o)
      }
    }
  }
}
