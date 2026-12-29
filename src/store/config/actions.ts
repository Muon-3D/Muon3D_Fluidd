import vuetify from '@/plugins/vuetify'
import { isPrinterSecureOrigin } from '@/services/secure-origin'
import { isPrivateIpv4 } from '@/services/muon-cloud/wt'
import type { ActionTree } from 'vuex'
import type { ConfigState, SaveByPath, InitConfig, InstanceConfig, UiSettings, ThemeConfig } from './types'
import type { RootState } from '../types'
import { SocketActions } from '@/api/socketActions'
import { loadLocaleMessagesAsync, getStartingLocale } from '@/plugins/i18n'
import { Waits } from '@/globals'
import type { AppTableHeader } from '@/types'
import type { FileFilterType } from '../files/types'
import { TinyColor, readability } from '@ctrl/tinycolor'
import { consola } from 'consola'
import { applyUiStyle } from '@/util/ui-style'
import { applyGlassIcons } from '@/util/glass-icons'
import { mergePersonal, pickPersonal, systemPrefersDark, themeModeOf } from '@/services/settings/general'
import { set } from 'lodash-es'
import { accountAppearance } from '@/services/settings/account-appearance'
import { isDarkFor, resolveAppearance, writeAppearance, type Appearance } from '@/services/settings/appearance'

/** How long start-up waits for the printer's own discovery file. It is a small static file: a slow answer is no answer. */
export const LAN_PRINTERS_TIMEOUT_MS = 5000

/** The most printers taken from the list, and the longest name: what is in it is other machines' word. */
export const MOST_LISTED = 64
const LONGEST_NAME = 64
/** The longest list that is read, in characters: 64 printers need a few thousand. */
const LONGEST_LIST = 256 * 1024

/** The three ranges of home networks. A provider's shared range (100.64/10) is not one: who is there is no neighbour. */
const isHomeAddress = (host: string) => isPrivateIpv4(host) && !host.startsWith('100.')

/**
 * The printers the serving printer hears announced on its network, or null when this is no list. Every entry is text from
 * another machine: a place to ask, on a home network only, and no proof of who is there. Who answers says that itself.
 */
const parseLanInstances = (value: unknown): InstanceConfig[] | null => {
  if (typeof value !== 'object' || value == null || !('version' in value) || !('printers' in value)) return null
  const feed = value as { version: unknown; printers: unknown }
  if (feed.version !== 1 || !Array.isArray(feed.printers)) return null

  const instances: InstanceConfig[] = []
  const seen = new Set<string>()
  for (const candidate of feed.printers) {
    if (instances.length === MOST_LISTED) break
    if (typeof candidate !== 'object' || candidate == null) continue
    const item = candidate as Record<string, unknown>
    if (
      typeof item.name !== 'string' || item.name.trim() === '' ||
      typeof item.apiUrl !== 'string' || typeof item.socketUrl !== 'string' ||
      typeof item.authKey !== 'string'
    ) continue

    try {
      const api = new URL(item.apiUrl)
      const socket = new URL(item.socketUrl)
      const identity = new URL(`http://${item.authKey}`)
      if (
        api.protocol !== 'http:' || socket.protocol !== 'ws:' ||
        !isHomeAddress(api.hostname) || api.host !== api.hostname || api.pathname !== '/' || api.search !== '' || api.hash !== '' ||
        api.host !== socket.host ||
        api.username !== '' || api.password !== '' ||
        socket.username !== '' || socket.password !== '' ||
        socket.pathname !== '/websocket' ||
        identity.hostname !== item.authKey || !identity.hostname.endsWith('.local') ||
        seen.has(item.apiUrl)
      ) continue
    } catch {
      continue
    }

    seen.add(item.apiUrl)
    instances.push({
      name: item.name.trim().slice(0, LONGEST_NAME),
      apiUrl: item.apiUrl,
      socketUrl: item.socketUrl,
      authKey: item.authKey,
      active: false,
      discovered: true
    })
  }
  return instances
}

async function readLanList (): Promise<string | null> {
  // muon/lan-printers.json is the printer's own file. An https page the printer does not serve itself (the hosted
  // site, or any other host) has none, so it is never asked for there (it only logged a 404 in the console).
  if (location.protocol === 'https:' && !isPrinterSecureOrigin()) return null
  // This runs inside the start-up (store `init` awaits it), so a file that never answers must not hold the page on
  // its splash: the read gives up after LAN_PRINTERS_TIMEOUT_MS and the page starts with no discovered printers (KAN-10103).
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), LAN_PRINTERS_TIMEOUT_MS)
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}muon/lan-printers.json`, {
      cache: 'no-store',
      redirect: 'error',
      signal: controller.signal
    })
    if (!response.ok) return null
    const text = await response.text()
    return text.length <= LONGEST_LIST ? text : null
  } catch (error) {
    consola.debug('Local printer discovery is unavailable', error)
    return null
  } finally {
    clearTimeout(timer)
  }
}

export const actions: ActionTree<ConfigState, RootState> = {
  /**
   * Reset our store
   */
  async reset ({ commit }) {
    commit('setReset')
  },

  readLanList,

  /** Publish the serving printer's list only once saved instances are in place. An empty list still counts. */
  async discoverLanInstances ({ commit }, started?: Promise<string | null>): Promise<boolean> {
    try {
      const text = await (started ?? readLanList())
      if (!text) return false
      const instances = parseLanInstances(JSON.parse(text))
      if (!instances) return false
      commit('setLanInstances', instances)
      return true
    } catch (error) {
      consola.debug('Local printer discovery is unavailable', error)
      return false
    }
  },

  /**
   * Init any file configs we may have.
   */
  async initUiSettings ({ commit, dispatch, state }, payload: Partial<UiSettings>) {
    commit('setInitUiSettings', payload)
    await dispatch('applyPersonal')
    dispatch('gcodePreview/applyViewerDefaults', undefined, { root: true })

    // Vuetify sometimes fails to apply the changes in a single operation but
    // doing it twice fixes it
    dispatch('onThemeChange', state.uiSettings.theme)
    dispatch('onThemeChange', state.uiSettings.theme)

    // Set the correct language.
    if (
      payload.general &&
      payload.general.locale
    ) {
      dispatch('onLocaleChange', payload.general.locale)
    }
  },

  async onThemeChange (_, payload: ThemeConfig) {
    const vuetifyTheme = vuetify.framework.theme

    // A pale accent that reads well on a dark surface is illegible as text on
    // a white one, so the light theme uses a darkened copy of the same hue.
    let primary = new TinyColor(payload.color)
    if (!payload.isDark) {
      while (primary.getLuminance() > 0.2) {
        primary = primary.darken(4)
      }
    }

    vuetifyTheme.dark = payload.isDark
    vuetifyTheme.currentTheme.primary = primary.toHexString()
    vuetifyTheme.currentTheme['primary-offset'] = primary.clone()
      .desaturate(5)
      .darken(10)
      .toHexString()
    vuetifyTheme.themes.dark.logo = payload.logo.light
    vuetifyTheme.themes.light.logo = payload.logo.dark

    // Text on a control filled with the accent (the glass style's prominent
    // buttons): white where it reads, otherwise black.
    document.documentElement.style.setProperty(
      '--m3d-on-accent',
      readability(primary, '#ffffff') >= 3 ? '#ffffff' : '#000000'
    )

    applyUiStyle(payload.style)
    applyGlassIcons(vuetify.framework.icons.values as unknown as Record<string, unknown>, payload.style === 'glass')
  },

  /**
   * Sets, and saves a locale change.
   */
  async onLocaleChange ({ dispatch, state }, payload: string) {
    // Set the correct language.
    // vuetify.framework.lang.current = state.uiSettings.general.locale

    // Add the wait.
    dispatch('wait/addWait', Waits.onLoadLanguage, { root: true })

    // Grab the browsers starting locale.
    const startingLocale = getStartingLocale()

    // Set the locale. If its set as default, use the starting locale.
    const locale = (payload !== 'default')
      ? await loadLocaleMessagesAsync(payload)
      : await loadLocaleMessagesAsync(startingLocale)

    // If the locale doesn't match what we have in settings, update it.
    if (
      state.uiSettings.general.locale !== payload
    ) {
      dispatch('saveByPath', {
        path: 'uiSettings.general.locale',
        value: (payload !== 'default') ? locale : payload,
        server: true
      })
    }
    dispatch('wait/removeWait', Waits.onLoadLanguage, { root: true })
  },

  /**
   * Inits the host configuration.
   */
  async initHost ({ commit }, payload: InitConfig) {
    commit('setInitHostConfig', payload.hostConfig)
  },

  /**
   * Inits any local storage state we may have.
   */
  async initLocal ({ commit }, payload: InitConfig) {
    commit('setInitInstances', payload) // Loads instances from local storage, and also inits the current instance.
  },

  /**
   * Ensure our instance is recorded, and set the current instance.
   */
  async onInitApiConfig ({ commit }, payload) {
    commit('setInitApiConfig', payload)
  },

  /**
   * Removes a known instance
   */
  async removeInstance ({ commit }, payload: InstanceConfig) {
    commit('setRemoveInstance', payload)
  },

  /** Records a saved printer's new address or its EndpointId. */
  async relocateInstance ({ commit }, payload: { apiUrl: string, changes: Partial<InstanceConfig>, sameAs?: string, entry?: InstanceConfig }) {
    commit('setRelocateInstance', payload)
  },

  /**
   * Updates a known instance
   */
  async updateInstance ({ commit, dispatch, state, getters }, value: InstanceConfig) {
    // First, update the name in ui settings.
    dispatch('saveByPath', {
      path: 'uiSettings.general.instanceName',
      value,
      server: true
    })

    // Now, find the instance in our instance list and update there.
    // The entry as it is saved: the getter lends it the open printer's key.
    const open = getters.getCurrentInstance as InstanceConfig | undefined
    let instance = open && (state.instances.includes(open) ? open : state.instances.find(i => i.apiUrl === open.apiUrl && !i.endpointId))
    if (instance) {
      instance = {
        ...instance,
        name: state.uiSettings.general.instanceName
      }
      // update the instance item (KAN-9809: the one holding this printer's id, not another printer saved at the same address)...
      commit('setUpdateInstanceName', { ...instance, sameAs: instance.endpointId ?? '' })
    }
  },

  /**
   * Saves keys to config. Assumes a root[key] structure
   * under state.config.
   */
  async saveByPath ({ commit }, config: SaveByPath) {
    commit('setSaveByPath', config)
    if (config.server) {
      SocketActions.serverWrite(config.path, config.value)
    }
  },

  /**
   * Add or update a given temp preset
   */
  async updatePreset ({ commit, state }, payload) {
    commit('setPreset', payload)
    SocketActions.serverWrite('uiSettings.dashboard.tempPresets', state.uiSettings.dashboard.tempPresets)
  },

  /**
   * Remove a temp preset
   */
  async removePreset ({ commit, state }, payload) {
    commit('setRemovePreset', payload)
    SocketActions.serverWrite('uiSettings.dashboard.tempPresets', state.uiSettings.dashboard.tempPresets)
  },

  async updateFileSystemActiveFilters ({ commit, state }, payload: { root: string, value: FileFilterType[] }) {
    commit('setFileSystemActiveFilters', payload)
    SocketActions.serverWrite(`uiSettings.fileSystem.activeFilters.${payload.root}`, state.uiSettings.fileSystem.activeFilters[payload.root])
  },

  async updateFileSystemSortBy ({ commit, state }, payload: { root: string, value: string | null }) {
    commit('setFileSystemSortBy', payload)
    SocketActions.serverWrite(`uiSettings.fileSystem.sortBy.${payload.root}`, state.uiSettings.fileSystem.sortBy[payload.root])
  },

  async updateFileSystemSortDesc ({ commit, state }, payload: { root: string, value: boolean | null }) {
    commit('setFileSystemSortDesc', payload)
    SocketActions.serverWrite(`uiSettings.fileSystem.sortDesc.${payload.root}`, state.uiSettings.fileSystem.sortDesc[payload.root])
  },

  /**
   * Toggle a tables header state based on its name and key.
   */
  async updateHeader ({ commit, state }, payload: { name: string; header: AppTableHeader }) {
    commit('setUpdateHeader', payload)
    if (state.uiSettings.tableHeaders[payload.name]) {
      SocketActions.serverWrite(`uiSettings.tableHeaders.${payload.name}`, state.uiSettings.tableHeaders[payload.name])
    }
  },

  /**
   * Puts someone's own Look and Ask before in effect over the printer's:
   * with `key`, theirs (quickCommandsKey of the account) from now on.
   */
  async applyPersonal ({ state, commit, dispatch }, key?: string | null) {
    if (key !== undefined) commit('setPersonalKey', key)
    if (!state.sharedPersonal) commit('setSharedPersonal', pickPersonal(state.uiSettings))
    const mine = state.personalKey ? state.uiSettings.personal?.[state.personalKey] : null
    const values = mergePersonal(state.sharedPersonal ?? {}, mine)
    if (themeModeOf({ isDark: values.theme.isDark ?? true, mode: values.theme.mode }) === 'auto') {
      values.theme.isDark = systemPrefersDark()
    }
    commit('setPersonalValues', values)
    dispatch('applyAppearance')
  },

  /** The browser owns the mode across sites. The account still owns the accent. */
  applyAppearance ({ state, commit, dispatch }) {
    const stored = accountAppearance.read()
    // Before the printer's settings arrive, with nothing chosen in this browser, the shell keeps the theme it
    // started in (KAN-2296): resolving now would put the default (dark) back and read the start theme as the printer's.
    const suite = window.muonTheme
    if (!stored && !state.uiSettingsLoaded && !suite) return
    const { appearance, migrate } = resolveAppearance(stored, state.uiSettings.theme)
    if (migrate) writeAppearance(migrate)
    if (suite && !suite.chosen) {
      const previous = accountAppearance.accountMode ?? migrate?.mode
      if (previous) suite.set(previous)
    }
    commit('setSaveByPath', { path: 'uiSettings.theme.color', value: appearance.color })
    commit('setThemeMode', suite?.mode ?? appearance.mode)
    const dark = suite ? suite.resolved === 'dark' : isDarkFor(appearance.mode)
    commit('setSaveByPath', { path: 'uiSettings.theme.isDark', value: dark })
    dispatch('onThemeChange', state.uiSettings.theme)
  },

  /** Apply immediately while the account update is in flight. */
  setAppearance ({ dispatch }, payload: Partial<Appearance>) {
    if (payload.mode) window.muonTheme?.set(payload.mode)
    accountAppearance.save(payload)
    dispatch('applyAppearance')
  },

  /**
   * Saves one of the personal settings (`theme.color`, `general.showUploadAndPrint`)
   * as this person's own on this printer; before anyone is known, for the printer.
   */
  async savePersonal ({ state, commit, dispatch }, payload: { path: string, value: unknown }) {
    commit('setSaveByPath', { path: `uiSettings.${payload.path}`, value: payload.value })
    const key = state.personalKey
    if (key) {
      await dispatch('saveByPath', { path: `uiSettings.personal.${key}.${payload.path}`, value: payload.value, server: true })
    } else {
      if (state.sharedPersonal) set(state.sharedPersonal, payload.path, payload.value)
      await dispatch('saveByPath', { path: `uiSettings.${payload.path}`, value: payload.value, server: true })
    }
  },

  /** The device switched between light and dark: Auto follows it. */
  async applySystemDark ({ state, commit, dispatch }, dark: boolean) {
    // The head already delivers the current resolution through applyAppearance.
    if (window.muonTheme) return
    if (themeModeOf(state.uiSettings.theme) !== 'auto' || state.uiSettings.theme.isDark === dark) return
    commit('setSaveByPath', { path: 'uiSettings.theme.isDark', value: dark })
    dispatch('onThemeChange', state.uiSettings.theme)
  }
}
