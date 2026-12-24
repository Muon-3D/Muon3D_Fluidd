import Vue from 'vue'
import { normalInstance } from '@/services/muon-cloud/ids'
import { printerWords } from '@/services/muon-cloud/printer-names'
import { differentPrinters, entryIn, isTheOneSaved, noteAdded, noteOpened, ownNameOf, sameAs, savedNames } from '@/services/muon-cloud/same-printer'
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

/**
 * An entry that now gets its key, or that a person names anew, needs its older name no more. Nor, once it has its key or the
 * person has said it is not that printer, the key it was stopped by meanwhile.
 */
function settled (instance: InstanceConfig, changes: Partial<InstanceConfig>): InstanceConfig {
  const kept = { ...instance }
  const keyed = !!changes.endpointId && !instance.endpointId
  if (keyed || changes.name !== undefined) delete kept.ownName
  if (keyed || changes.notSame?.some(id => id.toLowerCase() === kept.stopId?.toLowerCase())) {
    delete kept.stopId
    delete kept.stopGuess
    delete kept.stopOwn
  }
  if (keyed || (changes.apiUrl !== undefined && changes.apiUrl !== instance.apiUrl)) delete kept.stopMark
  return kept
}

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

  setSaveInstance (state, given: InstanceConfig) {
    const instance = normalInstance(given)
    const instances: InstanceConfig[] = (JSON.parse(localStorage.getItem(Globals.LOCAL_INSTANCES_STORAGE_KEY) ?? '[]') as InstanceConfig[]).map(normalInstance)
    const id = instance.endpointId
    const match = (saved: InstanceConfig) => id && saved.endpointId
      ? saved.endpointId === id
      // An entry without a key at this address, under another printer's name, is that one's: its address moved on.
      : saved.apiUrl === instance.apiUrl && !(id && differentPrinters(saved, instance))
    const at = instances.findIndex(match)
    if (at >= 0) {
      // Saved again: a factory-reset note older than this must not forget it.
      instances[at].savedAt = Date.now()
      localStorage.setItem(Globals.LOCAL_INSTANCES_STORAGE_KEY, JSON.stringify(instances))
      const held = state.instances.find(match)
      if (held) Vue.set(held, 'savedAt', instances[at].savedAt)
      return
    }
    if (!id) noteAdded(instance.apiUrl)
    instances.push({ ...instance, active: false, savedAt: instance.savedAt ?? Date.now() })
    localStorage.setItem(Globals.LOCAL_INSTANCES_STORAGE_KEY, JSON.stringify(instances))
    Vue.set(state, 'instances', instances)
  },

  setInitInstances (state, payload: InitConfig) {
    let instances: InstanceConfig[] = []
    const apiConfig = payload.apiConfig
    // const uiSettings = payload.uiSettings
    const uiSettings = state.uiSettings
    // Only an open the printer answered counts as newer than a factory-reset note.
    const openedAt = payload.apiConnected ? Date.now() : undefined
    if (Globals.LOCAL_INSTANCES_STORAGE_KEY in localStorage) {
      instances = (JSON.parse(localStorage[Globals.LOCAL_INSTANCES_STORAGE_KEY]) as InstanceConfig[]).map(normalInstance)
    }

    if ('temporary' in apiConfig && apiConfig.temporary) {
      instances.forEach(instance => { instance.active = false })
      Vue.set(state, 'instances', instances)
      return
    }

    // KAN-9809: two printers saved at one address (two laptop hotspots) are told apart by their id: the one that opened
    // is the entry at that address with its id, else one with no id yet; never another printer's entry.
    const wantId = (apiConfig as InstanceConfig | undefined)?.endpointId?.toLowerCase()
    const here = (instance: InstanceConfig) => instance.apiUrl === payload.apiConfig.apiUrl
    let i = wantId ? instances.findIndex((instance: InstanceConfig) => here(instance) && instance.endpointId?.toLowerCase() === wantId) : -1
    // Nor one saved there under another printer's name (KAN-13412): it would lose its name and become this one.
    if (i === -1) i = instances.findIndex((instance: InstanceConfig) => here(instance) && (!wantId || (!instance.endpointId && !differentPrinters(instance, apiConfig as InstanceConfig))))
    if (i === -1) {
      if (
        (uiSettings || uiSettings === null) &&
        (apiConfig && apiConfig.apiUrl !== '' && apiConfig.socketUrl !== '')
      ) {
        // Ensures we only add instances we've had a successful connection to.
        instances.forEach(instance => { instance.active = false })
        if (!wantId) noteAdded(payload.apiConfig.apiUrl)
        instances.push({ ...normalInstance(apiConfig as InstanceConfig), active: true, name: state.uiSettings.general.instanceName, ...(openedAt ? { savedAt: openedAt } : {}) })
      }
    } else {
      instances.forEach((instance, index) => {
        instance.active = (index === i)
        if (index === i && openedAt) {
          noteOpened(instance)
          instance.savedAt = openedAt
        }
        if (index === i && instance.name !== '') {
          if (!instance.endpointId && instance.ownName === undefined && instance.name !== state.uiSettings.general.instanceName) instance.ownName = instance.name
          instance.name = state.uiSettings.general.instanceName
        }
      })
    }
    localStorage.setItem(Globals.LOCAL_INSTANCES_STORAGE_KEY, JSON.stringify(instances))
    Vue.set(state, 'instances', instances)
  },

  setLanInstances (state, payload: InstanceConfig[]) {
    Vue.set(state, 'lanInstances', payload)
  },

  setUpdateInstanceName (state, payload) {
    // `sameAs` (KAN-9809): the EndpointId the entry being changed holds now, '' for none. With it, only that entry at the
    // address is changed: two printers saved at one address are two entries.
    // `entry`: that very entry, where more than one without a key may be saved there (KAN-13412).
    const { sameAs, entry, ...given } = payload
    const changes = normalInstance(given)
    const index = entry
      ? entryIn(state.instances, entry)
      : state.instances.findIndex(instance => instance.apiUrl === changes.apiUrl &&
        (sameAs === undefined || (instance.endpointId ?? '').toLowerCase() === String(sameAs).toLowerCase()))
    if (index > -1) {
      const instance = state.instances[index]
      const rest = { ...changes }
      delete rest.ownName
      Vue.set(state.instances, index, { ...settled(instance, rest), ...rest })
    }
    localStorage.setItem(Globals.LOCAL_INSTANCES_STORAGE_KEY, JSON.stringify(state.instances))
  },

  /**
   * A saved printer answered somewhere else, or said who it is: keep its new
   * address and its EndpointId. `payload.apiUrl` is the address it was saved at.
   */
  setRelocateInstance (state, payload: { apiUrl: string, changes: Partial<InstanceConfig>, sameAs?: string, entry?: InstanceConfig }) {
    // `sameAs` (KAN-9809): the EndpointId the entry being changed holds now, '' for none. With it, only that entry at the
    // address is changed: two printers saved at one address are two entries. Without it, the first at the address, as before.
    // `entry`: that very entry, where more than one without a key may be saved there (KAN-13412).
    const want = payload.sameAs === undefined ? undefined : payload.sameAs.toLowerCase()
    const index = payload.entry
      ? entryIn(state.instances, payload.entry)
      : state.instances.findIndex(instance => instance.apiUrl === payload.apiUrl &&
        (want === undefined || (instance.endpointId ?? '').toLowerCase() === want))
    if (index < 0) return
    const mover = state.instances[index]
    const moved = normalInstance(payload.changes as InstanceConfig).apiUrl
    const endpointId = (normalInstance(payload.changes as InstanceConfig).endpointId ?? mover.endpointId ?? '').toLowerCase()
    // Entries already at the new address. One for this same printer (or an old one with no id) is a duplicate; one for
    // another printer is a valid neighbour (two printers can share an address, KAN-9809) and is never removed.
    const here = moved && moved !== payload.apiUrl
      ? state.instances.filter(i => i !== mover && i.apiUrl === moved)
      : []
    const keyed = state.instances.filter(i => i.endpointId).map(i => ({ id: i.endpointId!, names: savedNames(i) }))
    const duplicate = here.find(i => !!endpointId && i.endpointId?.toLowerCase() === endpointId) ??
      here.find(i => !i.endpointId && (endpointId ? isTheOneSaved(i, endpointId, savedNames(mover), keyed) : !differentPrinters(i, mover)))
    if (!duplicate) {
      Vue.set(state.instances, index, { ...settled(mover, payload.changes), ...normalInstance(payload.changes as InstanceConfig) })
    } else if (!mover.active) {
      // The new address is saved already, for this same printer: drop the duplicate. What only this one knew stays: the
      // printer's key, without which it would be nobody's again (KAN-13412), and the name a person gave it.
      const mdnsHost = duplicate.mdnsHost ?? payload.changes.mdnsHost ?? mover.mdnsHost
      Vue.set(state.instances, state.instances.indexOf(duplicate), {
        ...settled(duplicate, { endpointId }),
        ...(endpointId ? { endpointId } : {}),
        ...(mdnsHost ? { mdnsHost } : {}),
        ...(mover.ownName ? { ownName: mover.ownName } : {}),
        ...(!printerWords(duplicate.name) && printerWords(mover.name) ? { name: mover.name } : {})
      })
      state.instances.splice(index, 1)
    } else {
      // Fluidd is connected through this entry: leave both until it is not.
      return
    }
    localStorage.setItem(Globals.LOCAL_INSTANCES_STORAGE_KEY, JSON.stringify(state.instances))
  },

  /**
   * The person said that the printer saved as `from` has a new key (new-key.ts): the entry becomes `instance`, in its place in
   * the list and under its own name. Nothing else of the old key's entries stays, nor a second entry of the new one.
   */
  setNewKey (state, { from, instance }: { from: InstanceConfig, instance: InstanceConfig }) {
    const at = entryIn(state.instances, from)
    const now = normalInstance(instance)
    if (at < 0 || !now.endpointId) return
    const of = (id: string | undefined) => state.instances.filter(i => !!id && i.endpointId?.toLowerCase() === id.toLowerCase())
    const [old, own] = [of(from.endpointId), of(now.endpointId)]
    const where = { ...now }
    for (const kept of ['stopId', 'stopGuess', 'stopOwn', 'stopMark', 'notSame'] as const) delete where[kept]
    const ownName = ownNameOf(old) ?? sameAs(from, now.endpointId, now.name).changes.ownName ?? ownNameOf(own)
    const next: InstanceConfig = {
      ...where,
      name: printerWords(from.name) ? from.name : now.name,
      ...(ownName ? { ownName } : {}),
      active: own.some(i => i.active),
      savedAt: Date.now()
    }
    const instances = state.instances.map((i, n) => n === at ? next : i).filter(i => i === next || !(old.includes(i) || own.includes(i)))
    localStorage.setItem(Globals.LOCAL_INSTANCES_STORAGE_KEY, JSON.stringify(instances))
    Vue.set(state, 'instances', instances)
  },

  /**
   * What the other entries kept of the key `from`: its printer has the key `to` now. The way of their stop goes. A person's
   * "that's not my printer" was said of the machine, so it holds for the new key too, or their stop could reach it unguarded;
   * and it stays for the old one, should that ever answer again. Only the entry that is this printer never says so of itself.
   */
  setForgetKey (state, { from, to }: { from: string, to: string }) {
    const is = (id: unknown) => typeof id === 'string' && id.toLowerCase() === from.toLowerCase()
    const now = to.toLowerCase()
    state.instances.forEach((given, at) => {
      if (!is(given.stopId) && !given.notSame?.some(is)) return
      const { stopId, stopGuess, stopOwn, notSame, ...rest } = given
      const own = given.endpointId?.toLowerCase()
      const said = (notSame ?? []).filter(id => typeof id === 'string').flatMap(id => is(id) ? (own === now ? [] : [id.toLowerCase(), now]) : [id.toLowerCase()])
      const others = [...new Set(said)].filter(id => id !== own)
      Vue.set(state.instances, at, {
        ...rest,
        ...(stopId && !is(stopId) ? { stopId, ...(stopGuess ? { stopGuess } : {}), ...(stopOwn ? { stopOwn } : {}) } : {}),
        ...(others.length ? { notSame: others } : {})
      })
    })
    localStorage.setItem(Globals.LOCAL_INSTANCES_STORAGE_KEY, JSON.stringify(state.instances))
  },

  /** Gives this very entry its mark (`stopMark`): two can be saved at one address, so neither that nor a name finds it. */
  setStopMark (state, instance: InstanceConfig) {
    const index = state.instances.indexOf(instance)
    if (index < 0) return
    Vue.set(state.instances[index], 'stopMark', uuidv4())
    localStorage.setItem(Globals.LOCAL_INSTANCES_STORAGE_KEY, JSON.stringify(state.instances))
  },

  setRemoveInstance (state, payload) {
    const instances = state.instances
    // KAN-9809: an entry is removed by its address and its id (none = none): Smew's removal never takes Newt, saved at
    // the same address, and an entry with no id never takes one that has an id.
    const id = typeof payload.endpointId === 'string' ? payload.endpointId.toLowerCase() : ''
    // Of two without a key at one address, the one that was asked for (KAN-13412).
    const exact = entryIn(instances, payload)
    const i = exact >= 0
      ? exact
      : instances.findIndex((instance: InstanceConfig) => instance.apiUrl === payload.apiUrl &&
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
