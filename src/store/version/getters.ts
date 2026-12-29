import type { GetterTree } from 'vuex'
import type { VersionState } from './types'
import type { RootState } from '../types'
import { valid, gt } from '@/util/versions'

export const getters: GetterTree<VersionState, RootState> = {
  /**
   * Returns an object indicating if any component (but system) has an update.
   */
  hasUpdates: (state, getters, rootState) => {
    const enableNotifications = rootState.config.uiSettings.general.enableVersionNotifications

    return (
      enableNotifications &&
      Object.keys(state.version_info)
        .filter(component => component !== 'system')
        .some(getters.hasUpdate)
    )
  },

  /**
   * Returns a boolean indicating if a given component has an update.
   */
  hasUpdate: (state) => (component: string): boolean => {
    const componentVersionInfo = state.version_info[component]

    if ('name' in componentVersionInfo) {
      const version = valid(componentVersionInfo.version)
      const remoteVersion = valid(componentVersionInfo.remote_version)
      if (version && remoteVersion) {
        return gt(remoteVersion, version)
      }
    } else if ('package_count' in componentVersionInfo) {
      return componentVersionInfo.package_count > 0
    }

    if ('current_hash' in componentVersionInfo && 'remote_hash' in componentVersionInfo) {
      return componentVersionInfo.current_hash !== componentVersionInfo.remote_hash
    }

    return false
  },

  getResponses: (state) => {
    return [...state.responses]
  }
}
