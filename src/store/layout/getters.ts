import type { GetterTree } from 'vuex'
import type { LayoutState, LayoutContainer, LayoutConfig } from './types'
import type { RootState } from '../types'
import { cloneDeep } from 'lodash-es'
import vuetify from '@/plugins/vuetify'

function layoutFor (state: LayoutState, name: string): LayoutContainer | undefined {
  return state.layouts[name] ?? (name.startsWith('dashboard') ? state.layouts.dashboard : undefined)
}

export const getters: GetterTree<LayoutState, RootState> = {
  /**
   * Return a layout (all containers) given a layout name.
   */
  getLayout: (state) => (name: string): LayoutContainer | undefined => {
    return cloneDeep(layoutFor(state, name))
  },

  /**
   * Return a specific layout config given the layout and id.
   */
  getConfig: (state) => (name: string, id: string): LayoutConfig | undefined => {
    const containers = layoutFor(state, name)
    if (containers) {
      for (const l in containers) {
        const config = containers[l].find(layout => layout.id === id)
        if (config) return cloneDeep(config)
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
