import type { ActionTree } from 'vuex'
import type { WebcamsState, WebcamConfig } from './types'
import type { RootState } from '../types'
import { SocketActions } from '@/api/socketActions'
import { Globals } from '@/globals'

export const actions: ActionTree<WebcamsState, RootState> = {
  async reset ({ commit }) {
    commit('setReset')
  },

  async init () {
    SocketActions.serverWebcamsList()
  },

  async initWebcams ({ commit }, payload) {
    commit('setInitWebcams', payload)
  },

  async updateWebcam ({ commit }, payload: WebcamConfig) {
    commit('setUpdateWebcam', payload)

    SocketActions.serverWebcamsWrite(payload)
  },

  async removeWebcam ({ commit }, payload: string) {
    commit('setRemoveWebcam', payload)

    SocketActions.serverWebcamsDelete(payload)
  },

  async updateActiveWebcam ({ commit, state }, payload: string) {
    commit('setActiveWebcam', payload)

    SocketActions.serverWrite(Globals.MOONRAKER_DB.fluidd.ROOTS.webcams.name + '.activeWebcam', state.activeWebcam)
  },

  async onWebcamsList ({ commit }, payload: { webcams: WebcamConfig[] }) {
    if (payload) {
      commit('setWebcamsList', payload)
    }
  },

  async onWebcamsChanged ({ commit }, payload: { webcams: WebcamConfig[] }) {
    if (payload) {
      commit('setWebcamsList', payload)
    }
  }
}
