import.meta.env = {"BASE_URL": "/", "BUILD_COMMIT": "d1270d4565e29ad81538c770c7dd4b9bf74ff076", "DEV": true, "HASH": "d1270d4\n", "MODE": "development", "PROD": false, "SSR": false, "VERSION": "1.31.0-rc.7", "VITE_CONTROL_FIRST_PAINT": "true", "VUE_APP_I18N_FALLBACK_LOCALE": "en", "VUE_APP_I18N_LOCALE": "en", "VUE_MUON_SLICER_URL": "/slicer/embed.html"};import vuetify from "/src/plugins/vuetify.ts";
import { SocketActions } from "/src/api/socketActions.ts";
import { loadLocaleMessagesAsync, getStartingLocale } from "/src/plugins/i18n.ts";
import { Waits } from "/src/globals.ts";
import { TinyColor, readability } from "/.vite-e2e/4291/deps/@ctrl_tinycolor.js?v=9b9fafc7";
import { consola } from "/.vite-e2e/4291/deps/consola.js?v=9b9fafc7";
import { applyUiStyle } from "/src/util/ui-style.ts";
import { applyGlassIcons } from "/src/util/glass-icons.ts";
import { mergePersonal, pickPersonal, systemPrefersDark, themeModeOf } from "/src/services/settings/general.ts";
import { set } from "/.vite-e2e/4291/deps/lodash-es.js?v=9b9fafc7";
const parseLanInstances = (value) => {
  if (typeof value !== "object" || value == null || !("version" in value) || !("printers" in value)) return [];
  const feed = value;
  if (feed.version !== 1 || !Array.isArray(feed.printers)) return [];
  const instances = [];
  const seen = /* @__PURE__ */ new Set();
  for (const candidate of feed.printers) {
    if (typeof candidate !== "object" || candidate == null) continue;
    const item = candidate;
    if (typeof item.name !== "string" || item.name.trim() === "" || typeof item.apiUrl !== "string" || typeof item.socketUrl !== "string" || typeof item.authKey !== "string") continue;
    try {
      const api = new URL(item.apiUrl);
      const socket = new URL(item.socketUrl);
      const identity = new URL(`http://${item.authKey}`);
      if (!["http:", "https:"].includes(api.protocol) || !["ws:", "wss:"].includes(socket.protocol) || api.hostname !== socket.hostname || api.username !== "" || api.password !== "" || socket.username !== "" || socket.password !== "" || socket.pathname !== "/websocket" || identity.hostname !== item.authKey || !identity.hostname.endsWith(".local") || seen.has(item.apiUrl)) continue;
    } catch {
      continue;
    }
    seen.add(item.apiUrl);
    instances.push({
      name: item.name.trim(),
      apiUrl: item.apiUrl,
      socketUrl: item.socketUrl,
      authKey: item.authKey,
      active: false,
      discovered: true
    });
  }
  return instances;
};
export const actions = {
  /**
   * Reset our store
   */
  async reset({ commit }) {
    commit("setReset");
  },
  async discoverLanInstances({ commit }) {
    try {
      const response = await fetch(`${import.meta.env.BASE_URL}muon/lan-printers.json`, {
        cache: "no-store"
      });
      if (!response.ok) return;
      const instances = parseLanInstances(await response.json());
      commit("setLanInstances", instances);
    } catch (error) {
      consola.debug("Local printer discovery is unavailable", error);
    }
  },
  /**
   * Init any file configs we may have.
   */
  async initUiSettings({ commit, dispatch, state }, payload) {
    commit("setInitUiSettings", payload);
    await dispatch("applyPersonal");
    dispatch("gcodePreview/applyViewerDefaults", void 0, { root: true });
    dispatch("onThemeChange", state.uiSettings.theme);
    dispatch("onThemeChange", state.uiSettings.theme);
    if (payload.general && payload.general.locale) {
      dispatch("onLocaleChange", payload.general.locale);
    }
  },
  async onThemeChange(_, payload) {
    const vuetifyTheme = vuetify.framework.theme;
    let primary = new TinyColor(payload.color);
    if (!payload.isDark) {
      while (primary.getLuminance() > 0.2) {
        primary = primary.darken(4);
      }
    }
    vuetifyTheme.dark = payload.isDark;
    vuetifyTheme.currentTheme.primary = primary.toHexString();
    vuetifyTheme.currentTheme["primary-offset"] = primary.clone().desaturate(5).darken(10).toHexString();
    vuetifyTheme.themes.dark.logo = payload.logo.light;
    vuetifyTheme.themes.light.logo = payload.logo.dark;
    document.documentElement.style.setProperty(
      "--m3d-on-accent",
      readability(primary, "#ffffff") >= 3 ? "#ffffff" : "#000000"
    );
    applyUiStyle(payload.style);
    applyGlassIcons(vuetify.framework.icons.values, payload.style === "glass");
  },
  /**
   * Sets, and saves a locale change.
   */
  async onLocaleChange({ dispatch, state }, payload) {
    dispatch("wait/addWait", Waits.onLoadLanguage, { root: true });
    const startingLocale = getStartingLocale();
    const locale = payload !== "default" ? await loadLocaleMessagesAsync(payload) : await loadLocaleMessagesAsync(startingLocale);
    if (state.uiSettings.general.locale !== payload) {
      dispatch("saveByPath", {
        path: "uiSettings.general.locale",
        value: payload !== "default" ? locale : payload,
        server: true
      });
    }
    dispatch("wait/removeWait", Waits.onLoadLanguage, { root: true });
  },
  /**
   * Inits the host configuration.
   */
  async initHost({ commit }, payload) {
    commit("setInitHostConfig", payload.hostConfig);
  },
  /**
   * Inits any local storage state we may have.
   */
  async initLocal({ commit }, payload) {
    commit("setInitInstances", payload);
  },
  /**
   * Ensure our instance is recorded, and set the current instance.
   */
  async onInitApiConfig({ commit }, payload) {
    commit("setInitApiConfig", payload);
  },
  /**
   * Removes a known instance
   */
  async removeInstance({ commit }, payload) {
    commit("setRemoveInstance", payload);
  },
  /** Records a saved printer's new address or its EndpointId. */
  async relocateInstance({ commit }, payload) {
    commit("setRelocateInstance", payload);
  },
  /**
   * Updates a known instance
   */
  async updateInstance({ commit, dispatch, state, getters }, value) {
    dispatch("saveByPath", {
      path: "uiSettings.general.instanceName",
      value,
      server: true
    });
    let instance = getters.getCurrentInstance;
    if (instance) {
      instance = {
        ...instance,
        name: state.uiSettings.general.instanceName
      };
      commit("setUpdateInstanceName", instance);
    }
  },
  /**
   * Saves keys to config. Assumes a root[key] structure
   * under state.config.
   */
  async saveByPath({ commit }, config) {
    commit("setSaveByPath", config);
    if (config.server) {
      SocketActions.serverWrite(config.path, config.value);
    }
  },
  /**
   * Add or update a given temp preset
   */
  async updatePreset({ commit, state }, payload) {
    commit("setPreset", payload);
    SocketActions.serverWrite("uiSettings.dashboard.tempPresets", state.uiSettings.dashboard.tempPresets);
  },
  /**
   * Remove a temp preset
   */
  async removePreset({ commit, state }, payload) {
    commit("setRemovePreset", payload);
    SocketActions.serverWrite("uiSettings.dashboard.tempPresets", state.uiSettings.dashboard.tempPresets);
  },
  async updateFileSystemActiveFilters({ commit, state }, payload) {
    commit("setFileSystemActiveFilters", payload);
    SocketActions.serverWrite(`uiSettings.fileSystem.activeFilters.${payload.root}`, state.uiSettings.fileSystem.activeFilters[payload.root]);
  },
  async updateFileSystemSortBy({ commit, state }, payload) {
    commit("setFileSystemSortBy", payload);
    SocketActions.serverWrite(`uiSettings.fileSystem.sortBy.${payload.root}`, state.uiSettings.fileSystem.sortBy[payload.root]);
  },
  async updateFileSystemSortDesc({ commit, state }, payload) {
    commit("setFileSystemSortDesc", payload);
    SocketActions.serverWrite(`uiSettings.fileSystem.sortDesc.${payload.root}`, state.uiSettings.fileSystem.sortDesc[payload.root]);
  },
  /**
   * Toggle a tables header state based on its name and key.
   */
  async updateHeader({ commit, state }, payload) {
    commit("setUpdateHeader", payload);
    if (state.uiSettings.tableHeaders[payload.name]) {
      SocketActions.serverWrite(`uiSettings.tableHeaders.${payload.name}`, state.uiSettings.tableHeaders[payload.name]);
    }
  },
  /**
   * Puts someone's own Look and Ask before in effect over the printer's:
   * with `key`, theirs (quickCommandsKey of the account) from now on.
   */
  async applyPersonal({ state, commit, dispatch }, key) {
    if (key !== void 0) commit("setPersonalKey", key);
    if (!state.sharedPersonal) commit("setSharedPersonal", pickPersonal(state.uiSettings));
    const mine = state.personalKey ? state.uiSettings.personal?.[state.personalKey] : null;
    const values = mergePersonal(state.sharedPersonal ?? {}, mine);
    if (themeModeOf({ isDark: values.theme.isDark ?? true, mode: values.theme.mode }) === "auto") {
      values.theme.isDark = systemPrefersDark();
    }
    commit("setPersonalValues", values);
    dispatch("onThemeChange", state.uiSettings.theme);
  },
  /**
   * Saves one of the personal settings (`theme.color`, `general.confirmOnEstop`)
   * as this person's own on this printer; before anyone is known, for the printer.
   */
  async savePersonal({ state, commit, dispatch }, payload) {
    commit("setSaveByPath", { path: `uiSettings.${payload.path}`, value: payload.value });
    const key = state.personalKey;
    if (key) {
      await dispatch("saveByPath", { path: `uiSettings.personal.${key}.${payload.path}`, value: payload.value, server: true });
    } else {
      if (state.sharedPersonal) set(state.sharedPersonal, payload.path, payload.value);
      await dispatch("saveByPath", { path: `uiSettings.${payload.path}`, value: payload.value, server: true });
    }
    if (payload.path.startsWith("theme.")) dispatch("onThemeChange", state.uiSettings.theme);
  },
  /** The device switched between light and dark: Auto follows it. */
  async applySystemDark({ state, commit, dispatch }, dark) {
    if (themeModeOf(state.uiSettings.theme) !== "auto" || state.uiSettings.theme.isDark === dark) return;
    commit("setSaveByPath", { path: "uiSettings.theme.isDark", value: dark });
    dispatch("onThemeChange", state.uiSettings.theme);
  },
  async updateTheme({ state, dispatch }, payload) {
    const updatedTheme = {
      ...state.uiSettings.theme,
      ...payload
    };
    dispatch("onThemeChange", updatedTheme);
    dispatch("saveByPath", {
      path: "uiSettings.theme",
      value: updatedTheme,
      server: true
    });
  }
};

//# sourceMappingURL=data:application/json;base64,eyJ2ZXJzaW9uIjozLCJzb3VyY2VzIjpbImFjdGlvbnMudHMiXSwic291cmNlc0NvbnRlbnQiOlsiaW1wb3J0IHZ1ZXRpZnkgZnJvbSAnQC9wbHVnaW5zL3Z1ZXRpZnknXG5pbXBvcnQgdHlwZSB7IEFjdGlvblRyZWUgfSBmcm9tICd2dWV4J1xuaW1wb3J0IHR5cGUgeyBDb25maWdTdGF0ZSwgU2F2ZUJ5UGF0aCwgSW5pdENvbmZpZywgSW5zdGFuY2VDb25maWcsIFVpU2V0dGluZ3MsIFRoZW1lQ29uZmlnIH0gZnJvbSAnLi90eXBlcydcbmltcG9ydCB0eXBlIHsgUm9vdFN0YXRlIH0gZnJvbSAnLi4vdHlwZXMnXG5pbXBvcnQgeyBTb2NrZXRBY3Rpb25zIH0gZnJvbSAnQC9hcGkvc29ja2V0QWN0aW9ucydcbmltcG9ydCB7IGxvYWRMb2NhbGVNZXNzYWdlc0FzeW5jLCBnZXRTdGFydGluZ0xvY2FsZSB9IGZyb20gJ0AvcGx1Z2lucy9pMThuJ1xuaW1wb3J0IHsgV2FpdHMgfSBmcm9tICdAL2dsb2JhbHMnXG5pbXBvcnQgdHlwZSB7IEFwcFRhYmxlSGVhZGVyIH0gZnJvbSAnQC90eXBlcydcbmltcG9ydCB0eXBlIHsgRmlsZUZpbHRlclR5cGUgfSBmcm9tICcuLi9maWxlcy90eXBlcydcbmltcG9ydCB7IFRpbnlDb2xvciwgcmVhZGFiaWxpdHkgfSBmcm9tICdAY3RybC90aW55Y29sb3InXG5pbXBvcnQgeyBjb25zb2xhIH0gZnJvbSAnY29uc29sYSdcbmltcG9ydCB7IGFwcGx5VWlTdHlsZSB9IGZyb20gJ0AvdXRpbC91aS1zdHlsZSdcbmltcG9ydCB7IGFwcGx5R2xhc3NJY29ucyB9IGZyb20gJ0AvdXRpbC9nbGFzcy1pY29ucydcbmltcG9ydCB7IG1lcmdlUGVyc29uYWwsIHBpY2tQZXJzb25hbCwgc3lzdGVtUHJlZmVyc0RhcmssIHRoZW1lTW9kZU9mIH0gZnJvbSAnQC9zZXJ2aWNlcy9zZXR0aW5ncy9nZW5lcmFsJ1xuaW1wb3J0IHsgc2V0IH0gZnJvbSAnbG9kYXNoLWVzJ1xuXG5jb25zdCBwYXJzZUxhbkluc3RhbmNlcyA9ICh2YWx1ZTogdW5rbm93bik6IEluc3RhbmNlQ29uZmlnW10gPT4ge1xuICBpZiAodHlwZW9mIHZhbHVlICE9PSAnb2JqZWN0JyB8fCB2YWx1ZSA9PSBudWxsIHx8ICEoJ3ZlcnNpb24nIGluIHZhbHVlKSB8fCAhKCdwcmludGVycycgaW4gdmFsdWUpKSByZXR1cm4gW11cbiAgY29uc3QgZmVlZCA9IHZhbHVlIGFzIHsgdmVyc2lvbjogdW5rbm93bjsgcHJpbnRlcnM6IHVua25vd24gfVxuICBpZiAoZmVlZC52ZXJzaW9uICE9PSAxIHx8ICFBcnJheS5pc0FycmF5KGZlZWQucHJpbnRlcnMpKSByZXR1cm4gW11cblxuICBjb25zdCBpbnN0YW5jZXM6IEluc3RhbmNlQ29uZmlnW10gPSBbXVxuICBjb25zdCBzZWVuID0gbmV3IFNldDxzdHJpbmc+KClcbiAgZm9yIChjb25zdCBjYW5kaWRhdGUgb2YgZmVlZC5wcmludGVycykge1xuICAgIGlmICh0eXBlb2YgY2FuZGlkYXRlICE9PSAnb2JqZWN0JyB8fCBjYW5kaWRhdGUgPT0gbnVsbCkgY29udGludWVcbiAgICBjb25zdCBpdGVtID0gY2FuZGlkYXRlIGFzIFJlY29yZDxzdHJpbmcsIHVua25vd24+XG4gICAgaWYgKFxuICAgICAgdHlwZW9mIGl0ZW0ubmFtZSAhPT0gJ3N0cmluZycgfHwgaXRlbS5uYW1lLnRyaW0oKSA9PT0gJycgfHxcbiAgICAgIHR5cGVvZiBpdGVtLmFwaVVybCAhPT0gJ3N0cmluZycgfHwgdHlwZW9mIGl0ZW0uc29ja2V0VXJsICE9PSAnc3RyaW5nJyB8fFxuICAgICAgdHlwZW9mIGl0ZW0uYXV0aEtleSAhPT0gJ3N0cmluZydcbiAgICApIGNvbnRpbnVlXG5cbiAgICB0cnkge1xuICAgICAgY29uc3QgYXBpID0gbmV3IFVSTChpdGVtLmFwaVVybClcbiAgICAgIGNvbnN0IHNvY2tldCA9IG5ldyBVUkwoaXRlbS5zb2NrZXRVcmwpXG4gICAgICBjb25zdCBpZGVudGl0eSA9IG5ldyBVUkwoYGh0dHA6Ly8ke2l0ZW0uYXV0aEtleX1gKVxuICAgICAgaWYgKFxuICAgICAgICAhWydodHRwOicsICdodHRwczonXS5pbmNsdWRlcyhhcGkucHJvdG9jb2wpIHx8XG4gICAgICAgICFbJ3dzOicsICd3c3M6J10uaW5jbHVkZXMoc29ja2V0LnByb3RvY29sKSB8fFxuICAgICAgICBhcGkuaG9zdG5hbWUgIT09IHNvY2tldC5ob3N0bmFtZSB8fFxuICAgICAgICBhcGkudXNlcm5hbWUgIT09ICcnIHx8IGFwaS5wYXNzd29yZCAhPT0gJycgfHxcbiAgICAgICAgc29ja2V0LnVzZXJuYW1lICE9PSAnJyB8fCBzb2NrZXQucGFzc3dvcmQgIT09ICcnIHx8XG4gICAgICAgIHNvY2tldC5wYXRobmFtZSAhPT0gJy93ZWJzb2NrZXQnIHx8XG4gICAgICAgIGlkZW50aXR5Lmhvc3RuYW1lICE9PSBpdGVtLmF1dGhLZXkgfHwgIWlkZW50aXR5Lmhvc3RuYW1lLmVuZHNXaXRoKCcubG9jYWwnKSB8fFxuICAgICAgICBzZWVuLmhhcyhpdGVtLmFwaVVybClcbiAgICAgICkgY29udGludWVcbiAgICB9IGNhdGNoIHtcbiAgICAgIGNvbnRpbnVlXG4gICAgfVxuXG4gICAgc2Vlbi5hZGQoaXRlbS5hcGlVcmwpXG4gICAgaW5zdGFuY2VzLnB1c2goe1xuICAgICAgbmFtZTogaXRlbS5uYW1lLnRyaW0oKSxcbiAgICAgIGFwaVVybDogaXRlbS5hcGlVcmwsXG4gICAgICBzb2NrZXRVcmw6IGl0ZW0uc29ja2V0VXJsLFxuICAgICAgYXV0aEtleTogaXRlbS5hdXRoS2V5LFxuICAgICAgYWN0aXZlOiBmYWxzZSxcbiAgICAgIGRpc2NvdmVyZWQ6IHRydWVcbiAgICB9KVxuICB9XG4gIHJldHVybiBpbnN0YW5jZXNcbn1cblxuZXhwb3J0IGNvbnN0IGFjdGlvbnM6IEFjdGlvblRyZWU8Q29uZmlnU3RhdGUsIFJvb3RTdGF0ZT4gPSB7XG4gIC8qKlxuICAgKiBSZXNldCBvdXIgc3RvcmVcbiAgICovXG4gIGFzeW5jIHJlc2V0ICh7IGNvbW1pdCB9KSB7XG4gICAgY29tbWl0KCdzZXRSZXNldCcpXG4gIH0sXG5cbiAgYXN5bmMgZGlzY292ZXJMYW5JbnN0YW5jZXMgKHsgY29tbWl0IH0pIHtcbiAgICB0cnkge1xuICAgICAgY29uc3QgcmVzcG9uc2UgPSBhd2FpdCBmZXRjaChgJHtpbXBvcnQubWV0YS5lbnYuQkFTRV9VUkx9bXVvbi9sYW4tcHJpbnRlcnMuanNvbmAsIHtcbiAgICAgICAgY2FjaGU6ICduby1zdG9yZSdcbiAgICAgIH0pXG4gICAgICBpZiAoIXJlc3BvbnNlLm9rKSByZXR1cm5cbiAgICAgIGNvbnN0IGluc3RhbmNlcyA9IHBhcnNlTGFuSW5zdGFuY2VzKGF3YWl0IHJlc3BvbnNlLmpzb24oKSlcbiAgICAgIGNvbW1pdCgnc2V0TGFuSW5zdGFuY2VzJywgaW5zdGFuY2VzKVxuICAgIH0gY2F0Y2ggKGVycm9yKSB7XG4gICAgICBjb25zb2xhLmRlYnVnKCdMb2NhbCBwcmludGVyIGRpc2NvdmVyeSBpcyB1bmF2YWlsYWJsZScsIGVycm9yKVxuICAgIH1cbiAgfSxcblxuICAvKipcbiAgICogSW5pdCBhbnkgZmlsZSBjb25maWdzIHdlIG1heSBoYXZlLlxuICAgKi9cbiAgYXN5bmMgaW5pdFVpU2V0dGluZ3MgKHsgY29tbWl0LCBkaXNwYXRjaCwgc3RhdGUgfSwgcGF5bG9hZDogUGFydGlhbDxVaVNldHRpbmdzPikge1xuICAgIGNvbW1pdCgnc2V0SW5pdFVpU2V0dGluZ3MnLCBwYXlsb2FkKVxuICAgIGF3YWl0IGRpc3BhdGNoKCdhcHBseVBlcnNvbmFsJylcbiAgICBkaXNwYXRjaCgnZ2NvZGVQcmV2aWV3L2FwcGx5Vmlld2VyRGVmYXVsdHMnLCB1bmRlZmluZWQsIHsgcm9vdDogdHJ1ZSB9KVxuXG4gICAgLy8gVnVldGlmeSBzb21ldGltZXMgZmFpbHMgdG8gYXBwbHkgdGhlIGNoYW5nZXMgaW4gYSBzaW5nbGUgb3BlcmF0aW9uIGJ1dFxuICAgIC8vIGRvaW5nIGl0IHR3aWNlIGZpeGVzIGl0XG4gICAgZGlzcGF0Y2goJ29uVGhlbWVDaGFuZ2UnLCBzdGF0ZS51aVNldHRpbmdzLnRoZW1lKVxuICAgIGRpc3BhdGNoKCdvblRoZW1lQ2hhbmdlJywgc3RhdGUudWlTZXR0aW5ncy50aGVtZSlcblxuICAgIC8vIFNldCB0aGUgY29ycmVjdCBsYW5ndWFnZS5cbiAgICBpZiAoXG4gICAgICBwYXlsb2FkLmdlbmVyYWwgJiZcbiAgICAgIHBheWxvYWQuZ2VuZXJhbC5sb2NhbGVcbiAgICApIHtcbiAgICAgIGRpc3BhdGNoKCdvbkxvY2FsZUNoYW5nZScsIHBheWxvYWQuZ2VuZXJhbC5sb2NhbGUpXG4gICAgfVxuICB9LFxuXG4gIGFzeW5jIG9uVGhlbWVDaGFuZ2UgKF8sIHBheWxvYWQ6IFRoZW1lQ29uZmlnKSB7XG4gICAgY29uc3QgdnVldGlmeVRoZW1lID0gdnVldGlmeS5mcmFtZXdvcmsudGhlbWVcblxuICAgIC8vIEEgcGFsZSBhY2NlbnQgdGhhdCByZWFkcyB3ZWxsIG9uIGEgZGFyayBzdXJmYWNlIGlzIGlsbGVnaWJsZSBhcyB0ZXh0IG9uXG4gICAgLy8gYSB3aGl0ZSBvbmUsIHNvIHRoZSBsaWdodCB0aGVtZSB1c2VzIGEgZGFya2VuZWQgY29weSBvZiB0aGUgc2FtZSBodWUuXG4gICAgbGV0IHByaW1hcnkgPSBuZXcgVGlueUNvbG9yKHBheWxvYWQuY29sb3IpXG4gICAgaWYgKCFwYXlsb2FkLmlzRGFyaykge1xuICAgICAgd2hpbGUgKHByaW1hcnkuZ2V0THVtaW5hbmNlKCkgPiAwLjIpIHtcbiAgICAgICAgcHJpbWFyeSA9IHByaW1hcnkuZGFya2VuKDQpXG4gICAgICB9XG4gICAgfVxuXG4gICAgdnVldGlmeVRoZW1lLmRhcmsgPSBwYXlsb2FkLmlzRGFya1xuICAgIHZ1ZXRpZnlUaGVtZS5jdXJyZW50VGhlbWUucHJpbWFyeSA9IHByaW1hcnkudG9IZXhTdHJpbmcoKVxuICAgIHZ1ZXRpZnlUaGVtZS5jdXJyZW50VGhlbWVbJ3ByaW1hcnktb2Zmc2V0J10gPSBwcmltYXJ5LmNsb25lKClcbiAgICAgIC5kZXNhdHVyYXRlKDUpXG4gICAgICAuZGFya2VuKDEwKVxuICAgICAgLnRvSGV4U3RyaW5nKClcbiAgICB2dWV0aWZ5VGhlbWUudGhlbWVzLmRhcmsubG9nbyA9IHBheWxvYWQubG9nby5saWdodFxuICAgIHZ1ZXRpZnlUaGVtZS50aGVtZXMubGlnaHQubG9nbyA9IHBheWxvYWQubG9nby5kYXJrXG5cbiAgICAvLyBUZXh0IG9uIGEgY29udHJvbCBmaWxsZWQgd2l0aCB0aGUgYWNjZW50ICh0aGUgZ2xhc3Mgc3R5bGUncyBwcm9taW5lbnRcbiAgICAvLyBidXR0b25zKTogd2hpdGUgd2hlcmUgaXQgcmVhZHMsIG90aGVyd2lzZSBibGFjay5cbiAgICBkb2N1bWVudC5kb2N1bWVudEVsZW1lbnQuc3R5bGUuc2V0UHJvcGVydHkoXG4gICAgICAnLS1tM2Qtb24tYWNjZW50JyxcbiAgICAgIHJlYWRhYmlsaXR5KHByaW1hcnksICcjZmZmZmZmJykgPj0gMyA/ICcjZmZmZmZmJyA6ICcjMDAwMDAwJ1xuICAgIClcblxuICAgIGFwcGx5VWlTdHlsZShwYXlsb2FkLnN0eWxlKVxuICAgIGFwcGx5R2xhc3NJY29ucyh2dWV0aWZ5LmZyYW1ld29yay5pY29ucy52YWx1ZXMgYXMgdW5rbm93biBhcyBSZWNvcmQ8c3RyaW5nLCB1bmtub3duPiwgcGF5bG9hZC5zdHlsZSA9PT0gJ2dsYXNzJylcbiAgfSxcblxuICAvKipcbiAgICogU2V0cywgYW5kIHNhdmVzIGEgbG9jYWxlIGNoYW5nZS5cbiAgICovXG4gIGFzeW5jIG9uTG9jYWxlQ2hhbmdlICh7IGRpc3BhdGNoLCBzdGF0ZSB9LCBwYXlsb2FkOiBzdHJpbmcpIHtcbiAgICAvLyBTZXQgdGhlIGNvcnJlY3QgbGFuZ3VhZ2UuXG4gICAgLy8gdnVldGlmeS5mcmFtZXdvcmsubGFuZy5jdXJyZW50ID0gc3RhdGUudWlTZXR0aW5ncy5nZW5lcmFsLmxvY2FsZVxuXG4gICAgLy8gQWRkIHRoZSB3YWl0LlxuICAgIGRpc3BhdGNoKCd3YWl0L2FkZFdhaXQnLCBXYWl0cy5vbkxvYWRMYW5ndWFnZSwgeyByb290OiB0cnVlIH0pXG5cbiAgICAvLyBHcmFiIHRoZSBicm93c2VycyBzdGFydGluZyBsb2NhbGUuXG4gICAgY29uc3Qgc3RhcnRpbmdMb2NhbGUgPSBnZXRTdGFydGluZ0xvY2FsZSgpXG5cbiAgICAvLyBTZXQgdGhlIGxvY2FsZS4gSWYgaXRzIHNldCBhcyBkZWZhdWx0LCB1c2UgdGhlIHN0YXJ0aW5nIGxvY2FsZS5cbiAgICBjb25zdCBsb2NhbGUgPSAocGF5bG9hZCAhPT0gJ2RlZmF1bHQnKVxuICAgICAgPyBhd2FpdCBsb2FkTG9jYWxlTWVzc2FnZXNBc3luYyhwYXlsb2FkKVxuICAgICAgOiBhd2FpdCBsb2FkTG9jYWxlTWVzc2FnZXNBc3luYyhzdGFydGluZ0xvY2FsZSlcblxuICAgIC8vIElmIHRoZSBsb2NhbGUgZG9lc24ndCBtYXRjaCB3aGF0IHdlIGhhdmUgaW4gc2V0dGluZ3MsIHVwZGF0ZSBpdC5cbiAgICBpZiAoXG4gICAgICBzdGF0ZS51aVNldHRpbmdzLmdlbmVyYWwubG9jYWxlICE9PSBwYXlsb2FkXG4gICAgKSB7XG4gICAgICBkaXNwYXRjaCgnc2F2ZUJ5UGF0aCcsIHtcbiAgICAgICAgcGF0aDogJ3VpU2V0dGluZ3MuZ2VuZXJhbC5sb2NhbGUnLFxuICAgICAgICB2YWx1ZTogKHBheWxvYWQgIT09ICdkZWZhdWx0JykgPyBsb2NhbGUgOiBwYXlsb2FkLFxuICAgICAgICBzZXJ2ZXI6IHRydWVcbiAgICAgIH0pXG4gICAgfVxuICAgIGRpc3BhdGNoKCd3YWl0L3JlbW92ZVdhaXQnLCBXYWl0cy5vbkxvYWRMYW5ndWFnZSwgeyByb290OiB0cnVlIH0pXG4gIH0sXG5cbiAgLyoqXG4gICAqIEluaXRzIHRoZSBob3N0IGNvbmZpZ3VyYXRpb24uXG4gICAqL1xuICBhc3luYyBpbml0SG9zdCAoeyBjb21taXQgfSwgcGF5bG9hZDogSW5pdENvbmZpZykge1xuICAgIGNvbW1pdCgnc2V0SW5pdEhvc3RDb25maWcnLCBwYXlsb2FkLmhvc3RDb25maWcpXG4gIH0sXG5cbiAgLyoqXG4gICAqIEluaXRzIGFueSBsb2NhbCBzdG9yYWdlIHN0YXRlIHdlIG1heSBoYXZlLlxuICAgKi9cbiAgYXN5bmMgaW5pdExvY2FsICh7IGNvbW1pdCB9LCBwYXlsb2FkOiBJbml0Q29uZmlnKSB7XG4gICAgY29tbWl0KCdzZXRJbml0SW5zdGFuY2VzJywgcGF5bG9hZCkgLy8gTG9hZHMgaW5zdGFuY2VzIGZyb20gbG9jYWwgc3RvcmFnZSwgYW5kIGFsc28gaW5pdHMgdGhlIGN1cnJlbnQgaW5zdGFuY2UuXG4gIH0sXG5cbiAgLyoqXG4gICAqIEVuc3VyZSBvdXIgaW5zdGFuY2UgaXMgcmVjb3JkZWQsIGFuZCBzZXQgdGhlIGN1cnJlbnQgaW5zdGFuY2UuXG4gICAqL1xuICBhc3luYyBvbkluaXRBcGlDb25maWcgKHsgY29tbWl0IH0sIHBheWxvYWQpIHtcbiAgICBjb21taXQoJ3NldEluaXRBcGlDb25maWcnLCBwYXlsb2FkKVxuICB9LFxuXG4gIC8qKlxuICAgKiBSZW1vdmVzIGEga25vd24gaW5zdGFuY2VcbiAgICovXG4gIGFzeW5jIHJlbW92ZUluc3RhbmNlICh7IGNvbW1pdCB9LCBwYXlsb2FkOiBJbnN0YW5jZUNvbmZpZykge1xuICAgIGNvbW1pdCgnc2V0UmVtb3ZlSW5zdGFuY2UnLCBwYXlsb2FkKVxuICB9LFxuXG4gIC8qKiBSZWNvcmRzIGEgc2F2ZWQgcHJpbnRlcidzIG5ldyBhZGRyZXNzIG9yIGl0cyBFbmRwb2ludElkLiAqL1xuICBhc3luYyByZWxvY2F0ZUluc3RhbmNlICh7IGNvbW1pdCB9LCBwYXlsb2FkOiB7IGFwaVVybDogc3RyaW5nLCBjaGFuZ2VzOiBQYXJ0aWFsPEluc3RhbmNlQ29uZmlnPiB9KSB7XG4gICAgY29tbWl0KCdzZXRSZWxvY2F0ZUluc3RhbmNlJywgcGF5bG9hZClcbiAgfSxcblxuICAvKipcbiAgICogVXBkYXRlcyBhIGtub3duIGluc3RhbmNlXG4gICAqL1xuICBhc3luYyB1cGRhdGVJbnN0YW5jZSAoeyBjb21taXQsIGRpc3BhdGNoLCBzdGF0ZSwgZ2V0dGVycyB9LCB2YWx1ZTogSW5zdGFuY2VDb25maWcpIHtcbiAgICAvLyBGaXJzdCwgdXBkYXRlIHRoZSBuYW1lIGluIHVpIHNldHRpbmdzLlxuICAgIGRpc3BhdGNoKCdzYXZlQnlQYXRoJywge1xuICAgICAgcGF0aDogJ3VpU2V0dGluZ3MuZ2VuZXJhbC5pbnN0YW5jZU5hbWUnLFxuICAgICAgdmFsdWUsXG4gICAgICBzZXJ2ZXI6IHRydWVcbiAgICB9KVxuXG4gICAgLy8gTm93LCBmaW5kIHRoZSBpbnN0YW5jZSBpbiBvdXIgaW5zdGFuY2UgbGlzdCBhbmQgdXBkYXRlIHRoZXJlLlxuICAgIGxldCBpbnN0YW5jZSA9IGdldHRlcnMuZ2V0Q3VycmVudEluc3RhbmNlXG4gICAgaWYgKGluc3RhbmNlKSB7XG4gICAgICBpbnN0YW5jZSA9IHtcbiAgICAgICAgLi4uaW5zdGFuY2UsXG4gICAgICAgIG5hbWU6IHN0YXRlLnVpU2V0dGluZ3MuZ2VuZXJhbC5pbnN0YW5jZU5hbWVcbiAgICAgIH1cbiAgICAgIC8vIHVwZGF0ZSB0aGUgaW5zdGFuY2UgaXRlbS4uLlxuICAgICAgY29tbWl0KCdzZXRVcGRhdGVJbnN0YW5jZU5hbWUnLCBpbnN0YW5jZSlcbiAgICB9XG4gIH0sXG5cbiAgLyoqXG4gICAqIFNhdmVzIGtleXMgdG8gY29uZmlnLiBBc3N1bWVzIGEgcm9vdFtrZXldIHN0cnVjdHVyZVxuICAgKiB1bmRlciBzdGF0ZS5jb25maWcuXG4gICAqL1xuICBhc3luYyBzYXZlQnlQYXRoICh7IGNvbW1pdCB9LCBjb25maWc6IFNhdmVCeVBhdGgpIHtcbiAgICBjb21taXQoJ3NldFNhdmVCeVBhdGgnLCBjb25maWcpXG4gICAgaWYgKGNvbmZpZy5zZXJ2ZXIpIHtcbiAgICAgIFNvY2tldEFjdGlvbnMuc2VydmVyV3JpdGUoY29uZmlnLnBhdGgsIGNvbmZpZy52YWx1ZSlcbiAgICB9XG4gIH0sXG5cbiAgLyoqXG4gICAqIEFkZCBvciB1cGRhdGUgYSBnaXZlbiB0ZW1wIHByZXNldFxuICAgKi9cbiAgYXN5bmMgdXBkYXRlUHJlc2V0ICh7IGNvbW1pdCwgc3RhdGUgfSwgcGF5bG9hZCkge1xuICAgIGNvbW1pdCgnc2V0UHJlc2V0JywgcGF5bG9hZClcbiAgICBTb2NrZXRBY3Rpb25zLnNlcnZlcldyaXRlKCd1aVNldHRpbmdzLmRhc2hib2FyZC50ZW1wUHJlc2V0cycsIHN0YXRlLnVpU2V0dGluZ3MuZGFzaGJvYXJkLnRlbXBQcmVzZXRzKVxuICB9LFxuXG4gIC8qKlxuICAgKiBSZW1vdmUgYSB0ZW1wIHByZXNldFxuICAgKi9cbiAgYXN5bmMgcmVtb3ZlUHJlc2V0ICh7IGNvbW1pdCwgc3RhdGUgfSwgcGF5bG9hZCkge1xuICAgIGNvbW1pdCgnc2V0UmVtb3ZlUHJlc2V0JywgcGF5bG9hZClcbiAgICBTb2NrZXRBY3Rpb25zLnNlcnZlcldyaXRlKCd1aVNldHRpbmdzLmRhc2hib2FyZC50ZW1wUHJlc2V0cycsIHN0YXRlLnVpU2V0dGluZ3MuZGFzaGJvYXJkLnRlbXBQcmVzZXRzKVxuICB9LFxuXG4gIGFzeW5jIHVwZGF0ZUZpbGVTeXN0ZW1BY3RpdmVGaWx0ZXJzICh7IGNvbW1pdCwgc3RhdGUgfSwgcGF5bG9hZDogeyByb290OiBzdHJpbmcsIHZhbHVlOiBGaWxlRmlsdGVyVHlwZVtdIH0pIHtcbiAgICBjb21taXQoJ3NldEZpbGVTeXN0ZW1BY3RpdmVGaWx0ZXJzJywgcGF5bG9hZClcbiAgICBTb2NrZXRBY3Rpb25zLnNlcnZlcldyaXRlKGB1aVNldHRpbmdzLmZpbGVTeXN0ZW0uYWN0aXZlRmlsdGVycy4ke3BheWxvYWQucm9vdH1gLCBzdGF0ZS51aVNldHRpbmdzLmZpbGVTeXN0ZW0uYWN0aXZlRmlsdGVyc1twYXlsb2FkLnJvb3RdKVxuICB9LFxuXG4gIGFzeW5jIHVwZGF0ZUZpbGVTeXN0ZW1Tb3J0QnkgKHsgY29tbWl0LCBzdGF0ZSB9LCBwYXlsb2FkOiB7IHJvb3Q6IHN0cmluZywgdmFsdWU6IHN0cmluZyB8IG51bGwgfSkge1xuICAgIGNvbW1pdCgnc2V0RmlsZVN5c3RlbVNvcnRCeScsIHBheWxvYWQpXG4gICAgU29ja2V0QWN0aW9ucy5zZXJ2ZXJXcml0ZShgdWlTZXR0aW5ncy5maWxlU3lzdGVtLnNvcnRCeS4ke3BheWxvYWQucm9vdH1gLCBzdGF0ZS51aVNldHRpbmdzLmZpbGVTeXN0ZW0uc29ydEJ5W3BheWxvYWQucm9vdF0pXG4gIH0sXG5cbiAgYXN5bmMgdXBkYXRlRmlsZVN5c3RlbVNvcnREZXNjICh7IGNvbW1pdCwgc3RhdGUgfSwgcGF5bG9hZDogeyByb290OiBzdHJpbmcsIHZhbHVlOiBib29sZWFuIHwgbnVsbCB9KSB7XG4gICAgY29tbWl0KCdzZXRGaWxlU3lzdGVtU29ydERlc2MnLCBwYXlsb2FkKVxuICAgIFNvY2tldEFjdGlvbnMuc2VydmVyV3JpdGUoYHVpU2V0dGluZ3MuZmlsZVN5c3RlbS5zb3J0RGVzYy4ke3BheWxvYWQucm9vdH1gLCBzdGF0ZS51aVNldHRpbmdzLmZpbGVTeXN0ZW0uc29ydERlc2NbcGF5bG9hZC5yb290XSlcbiAgfSxcblxuICAvKipcbiAgICogVG9nZ2xlIGEgdGFibGVzIGhlYWRlciBzdGF0ZSBiYXNlZCBvbiBpdHMgbmFtZSBhbmQga2V5LlxuICAgKi9cbiAgYXN5bmMgdXBkYXRlSGVhZGVyICh7IGNvbW1pdCwgc3RhdGUgfSwgcGF5bG9hZDogeyBuYW1lOiBzdHJpbmc7IGhlYWRlcjogQXBwVGFibGVIZWFkZXIgfSkge1xuICAgIGNvbW1pdCgnc2V0VXBkYXRlSGVhZGVyJywgcGF5bG9hZClcbiAgICBpZiAoc3RhdGUudWlTZXR0aW5ncy50YWJsZUhlYWRlcnNbcGF5bG9hZC5uYW1lXSkge1xuICAgICAgU29ja2V0QWN0aW9ucy5zZXJ2ZXJXcml0ZShgdWlTZXR0aW5ncy50YWJsZUhlYWRlcnMuJHtwYXlsb2FkLm5hbWV9YCwgc3RhdGUudWlTZXR0aW5ncy50YWJsZUhlYWRlcnNbcGF5bG9hZC5uYW1lXSlcbiAgICB9XG4gIH0sXG5cbiAgLyoqXG4gICAqIFB1dHMgc29tZW9uZSdzIG93biBMb29rIGFuZCBBc2sgYmVmb3JlIGluIGVmZmVjdCBvdmVyIHRoZSBwcmludGVyJ3M6XG4gICAqIHdpdGggYGtleWAsIHRoZWlycyAocXVpY2tDb21tYW5kc0tleSBvZiB0aGUgYWNjb3VudCkgZnJvbSBub3cgb24uXG4gICAqL1xuICBhc3luYyBhcHBseVBlcnNvbmFsICh7IHN0YXRlLCBjb21taXQsIGRpc3BhdGNoIH0sIGtleT86IHN0cmluZyB8IG51bGwpIHtcbiAgICBpZiAoa2V5ICE9PSB1bmRlZmluZWQpIGNvbW1pdCgnc2V0UGVyc29uYWxLZXknLCBrZXkpXG4gICAgaWYgKCFzdGF0ZS5zaGFyZWRQZXJzb25hbCkgY29tbWl0KCdzZXRTaGFyZWRQZXJzb25hbCcsIHBpY2tQZXJzb25hbChzdGF0ZS51aVNldHRpbmdzKSlcbiAgICBjb25zdCBtaW5lID0gc3RhdGUucGVyc29uYWxLZXkgPyBzdGF0ZS51aVNldHRpbmdzLnBlcnNvbmFsPy5bc3RhdGUucGVyc29uYWxLZXldIDogbnVsbFxuICAgIGNvbnN0IHZhbHVlcyA9IG1lcmdlUGVyc29uYWwoc3RhdGUuc2hhcmVkUGVyc29uYWwgPz8ge30sIG1pbmUpXG4gICAgaWYgKHRoZW1lTW9kZU9mKHsgaXNEYXJrOiB2YWx1ZXMudGhlbWUuaXNEYXJrID8/IHRydWUsIG1vZGU6IHZhbHVlcy50aGVtZS5tb2RlIH0pID09PSAnYXV0bycpIHtcbiAgICAgIHZhbHVlcy50aGVtZS5pc0RhcmsgPSBzeXN0ZW1QcmVmZXJzRGFyaygpXG4gICAgfVxuICAgIGNvbW1pdCgnc2V0UGVyc29uYWxWYWx1ZXMnLCB2YWx1ZXMpXG4gICAgZGlzcGF0Y2goJ29uVGhlbWVDaGFuZ2UnLCBzdGF0ZS51aVNldHRpbmdzLnRoZW1lKVxuICB9LFxuXG4gIC8qKlxuICAgKiBTYXZlcyBvbmUgb2YgdGhlIHBlcnNvbmFsIHNldHRpbmdzIChgdGhlbWUuY29sb3JgLCBgZ2VuZXJhbC5jb25maXJtT25Fc3RvcGApXG4gICAqIGFzIHRoaXMgcGVyc29uJ3Mgb3duIG9uIHRoaXMgcHJpbnRlcjsgYmVmb3JlIGFueW9uZSBpcyBrbm93biwgZm9yIHRoZSBwcmludGVyLlxuICAgKi9cbiAgYXN5bmMgc2F2ZVBlcnNvbmFsICh7IHN0YXRlLCBjb21taXQsIGRpc3BhdGNoIH0sIHBheWxvYWQ6IHsgcGF0aDogc3RyaW5nLCB2YWx1ZTogdW5rbm93biB9KSB7XG4gICAgY29tbWl0KCdzZXRTYXZlQnlQYXRoJywgeyBwYXRoOiBgdWlTZXR0aW5ncy4ke3BheWxvYWQucGF0aH1gLCB2YWx1ZTogcGF5bG9hZC52YWx1ZSB9KVxuICAgIGNvbnN0IGtleSA9IHN0YXRlLnBlcnNvbmFsS2V5XG4gICAgaWYgKGtleSkge1xuICAgICAgYXdhaXQgZGlzcGF0Y2goJ3NhdmVCeVBhdGgnLCB7IHBhdGg6IGB1aVNldHRpbmdzLnBlcnNvbmFsLiR7a2V5fS4ke3BheWxvYWQucGF0aH1gLCB2YWx1ZTogcGF5bG9hZC52YWx1ZSwgc2VydmVyOiB0cnVlIH0pXG4gICAgfSBlbHNlIHtcbiAgICAgIGlmIChzdGF0ZS5zaGFyZWRQZXJzb25hbCkgc2V0KHN0YXRlLnNoYXJlZFBlcnNvbmFsLCBwYXlsb2FkLnBhdGgsIHBheWxvYWQudmFsdWUpXG4gICAgICBhd2FpdCBkaXNwYXRjaCgnc2F2ZUJ5UGF0aCcsIHsgcGF0aDogYHVpU2V0dGluZ3MuJHtwYXlsb2FkLnBhdGh9YCwgdmFsdWU6IHBheWxvYWQudmFsdWUsIHNlcnZlcjogdHJ1ZSB9KVxuICAgIH1cbiAgICBpZiAocGF5bG9hZC5wYXRoLnN0YXJ0c1dpdGgoJ3RoZW1lLicpKSBkaXNwYXRjaCgnb25UaGVtZUNoYW5nZScsIHN0YXRlLnVpU2V0dGluZ3MudGhlbWUpXG4gIH0sXG5cbiAgLyoqIFRoZSBkZXZpY2Ugc3dpdGNoZWQgYmV0d2VlbiBsaWdodCBhbmQgZGFyazogQXV0byBmb2xsb3dzIGl0LiAqL1xuICBhc3luYyBhcHBseVN5c3RlbURhcmsgKHsgc3RhdGUsIGNvbW1pdCwgZGlzcGF0Y2ggfSwgZGFyazogYm9vbGVhbikge1xuICAgIGlmICh0aGVtZU1vZGVPZihzdGF0ZS51aVNldHRpbmdzLnRoZW1lKSAhPT0gJ2F1dG8nIHx8IHN0YXRlLnVpU2V0dGluZ3MudGhlbWUuaXNEYXJrID09PSBkYXJrKSByZXR1cm5cbiAgICBjb21taXQoJ3NldFNhdmVCeVBhdGgnLCB7IHBhdGg6ICd1aVNldHRpbmdzLnRoZW1lLmlzRGFyaycsIHZhbHVlOiBkYXJrIH0pXG4gICAgZGlzcGF0Y2goJ29uVGhlbWVDaGFuZ2UnLCBzdGF0ZS51aVNldHRpbmdzLnRoZW1lKVxuICB9LFxuXG4gIGFzeW5jIHVwZGF0ZVRoZW1lICh7IHN0YXRlLCBkaXNwYXRjaCB9LCBwYXlsb2FkOiBQYXJ0aWFsPFRoZW1lQ29uZmlnPikge1xuICAgIGNvbnN0IHVwZGF0ZWRUaGVtZTogVGhlbWVDb25maWcgPSB7XG4gICAgICAuLi5zdGF0ZS51aVNldHRpbmdzLnRoZW1lLFxuICAgICAgLi4ucGF5bG9hZFxuICAgIH1cblxuICAgIGRpc3BhdGNoKCdvblRoZW1lQ2hhbmdlJywgdXBkYXRlZFRoZW1lKVxuXG4gICAgZGlzcGF0Y2goJ3NhdmVCeVBhdGgnLCB7XG4gICAgICBwYXRoOiAndWlTZXR0aW5ncy50aGVtZScsXG4gICAgICB2YWx1ZTogdXBkYXRlZFRoZW1lLFxuICAgICAgc2VydmVyOiB0cnVlXG4gICAgfSlcbiAgfVxufVxuIl0sIm1hcHBpbmdzIjoiQUFBQSxPQUFPLGFBQWE7QUFJcEIsU0FBUyxxQkFBcUI7QUFDOUIsU0FBUyx5QkFBeUIseUJBQXlCO0FBQzNELFNBQVMsYUFBYTtBQUd0QixTQUFTLFdBQVcsbUJBQW1CO0FBQ3ZDLFNBQVMsZUFBZTtBQUN4QixTQUFTLG9CQUFvQjtBQUM3QixTQUFTLHVCQUF1QjtBQUNoQyxTQUFTLGVBQWUsY0FBYyxtQkFBbUIsbUJBQW1CO0FBQzVFLFNBQVMsV0FBVztBQUVwQixNQUFNLG9CQUFvQixDQUFDLFVBQXFDO0FBQzlELE1BQUksT0FBTyxVQUFVLFlBQVksU0FBUyxRQUFRLEVBQUUsYUFBYSxVQUFVLEVBQUUsY0FBYyxPQUFRLFFBQU8sQ0FBQztBQUMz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