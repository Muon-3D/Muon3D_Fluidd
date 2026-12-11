import type { GetterTree } from 'vuex'
import type { LayoutState, LayoutContainer, LayoutConfig } from './types'
import type { RootState } from '../types'
import { cloneDeep } from 'lodash-es'
import vuetify from '@/plugins/vuetify'

export const getters: GetterTree<LayoutState, RootState> = {
  /**
   * Return a layout (all containers) given a layout name.
   */
  getLayout: (state) => (name: string): LayoutContainer | undefined => {
    if (state.layouts[name]) {
      return cloneDeep(state.layouts[name])
      // return { ...state.layouts[name] }
    } else if (name.startsWith('dashboard')) {
      return cloneDeep(state.layouts.dashboard)
    }
  },

  /**
   * Return a specific layout config given the layout and id.
   */
  getConfig: (state, getters) => (name: string, id: string): LayoutConfig | undefined => {
    const containers: LayoutContainer = getters.getLayout(name)
    if (containers) {
      for (const l in containers) {
        const config = containers[l].find(layout => layout.id === id)
        if (config) return { ...config }
      }
    }
  },

  getSpecificLayoutName: (state, getters, rootState, rootGetters): string => {
    const user = rootGetters['auth/getCurrentUser']
    if (!user) return 'dashboard'

    const size = vuetify.framework.breakpoint.name
    return `dashboard-${size}-${user.username}`
  }
}
