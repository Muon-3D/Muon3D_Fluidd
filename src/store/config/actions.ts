import vuetify from '@/plugins/vuetify'
import { isPrinterSecureOrigin } from '@/services/secure-origin'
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
import { isDarkFor, readAppearance, resolveAppearance, writeAppearance, type Appearance } from '@/services/settings/appearance'

/** How long start-up waits for the printer's own discovery file. It is a small static file: a slow answer is no answer. */
export const LAN_PRINTERS_TIMEOUT_MS = 5000

const parseLanInstances = (value: unknown): InstanceConfig[] => {
  if (typeof value !== 'object' || value == null || !('version' in value) || !('printers' in value)) return []
  const feed = value as { version: unknown; printers: unknown }
  if (feed.version !== 1 || !Array.isArray(feed.printers)) return []

  const instances: InstanceConfig[] = []
  const seen = new Set<string>()
  for (const candidate of feed.printers) {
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
        !['http:', 'https:'].includes(api.protocol) ||
        !['ws:', 'wss:'].includes(socket.protocol) ||
        api.hostname !== socket.hostname ||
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
      name: item.name.trim(),
      apiUrl: item.apiUrl,
      socketUrl: item.socketUrl,
      authKey: item.authKey,
      active: false,
      discovered: true
    })
  }
  return instances
}

export const actions: ActionTree<ConfigState, RootState> = {
  /**
   * Reset our store
   */
  async reset ({ commit }) {
    commit('setReset')
  },

  async discoverLanInstances ({ commit }) {
    // muon/lan-printers.json is the printer's own file. An https page the printer does not serve itself (the hosted
    // site, or any other host) has none, so it is never asked for there (it only logged a 404 in the console).
    // Control served by the printer, over http or on its own secure name, is unchanged.
    if (location.protocol === 'https:' && !isPrinterSecureOrigin()) return
    // This runs inside the start-up (store `init` awaits it), so a file that never answers must not hold the page on
    // its splash: the read gives up after LAN_PRINTERS_TIMEOUT_MS and the page starts with no discovered printers (KAN-10103).
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), LAN_PRINTERS_TIMEOUT_MS)
    try {
      const response = await fetch(`${import.meta.env.BASE_URL}muon/lan-printers.json`, {
        cache: 'no-store',
        signal: controller.signal
      })
      if (!response.ok) return
      const instances = parseLanInstances(await response.json())
      commit('setLanInstances', instances)
    } catch (error) {
      consola.debug('Local printer discovery is unavailable', error)
    } finally {
      clearTimeout(timer)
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
  async relocateInstance ({ commit }, payload: { apiUrl: string, changes: Partial<InstanceConfig>, sameAs?: string }) {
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
    let instance = getters.getCurrentInstance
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

  /**
   * The person's Light/Dark/Auto and accent, which are this browser's rather
   * than a printer's (KAN-6106): theirs over whatever the printer saved, and a
   * theme a printer saved before is kept as theirs the first time.
   */
  applyAppearance ({ state, commit, dispatch }) {
    const stored = readAppearance()
    // Before the printer's settings arrive, with nothing chosen in this browser, the shell keeps the theme it
    // started in (KAN-2296): resolving now would put the default (dark) back and read the start theme as the printer's.
    if (!stored && !state.uiSettingsLoaded) return
    const { appearance, migrate } = resolveAppearance(stored, state.uiSettings.theme)
    if (migrate) writeAppearance(migrate)
    commit('setSaveByPath', { path: 'uiSettings.theme.color', value: appearance.color })
    commit('setThemeMode', appearance.mode)
    commit('setSaveByPath', { path: 'uiSettings.theme.isDark', value: isDarkFor(appearance.mode) })
    dispatch('onThemeChange', state.uiSettings.theme)
  },

  /** Saves a choice of accent or Light/Dark/Auto in this browser, and shows it. */
  setAppearance ({ dispatch }, payload: Partial<Appearance>) {
    writeAppearance({ ...(readAppearance() ?? {}), ...payload })
    dispatch('applyAppearance')
  },

  /**
   * Saves one of the personal settings (`theme.color`, `general.confirmOnEstop`)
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
    if (themeModeOf(state.uiSettings.theme) !== 'auto' || state.uiSettings.theme.isDark === dark) return
    commit('setSaveByPath', { path: 'uiSettings.theme.isDark', value: dark })
    dispatch('onThemeChange', state.uiSettings.theme)
  },

  async updateTheme ({ state, dispatch }, payload: Partial<ThemeConfig>) {
    const updatedTheme: ThemeConfig = {
      ...state.uiSettings.theme,
      ...payload
    }

    dispatch('onThemeChange', updatedTheme)

    dispatch('saveByPath', {
      path: 'uiSettings.theme',
      value: updatedTheme,
      server: true
    })
  }
}
