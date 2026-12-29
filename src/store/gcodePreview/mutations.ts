import type { MutationTree } from 'vuex'
import { defaultState } from './state'
import type { GcodePreviewState, ViewerOptions } from './types'
import Vue from 'vue'
import IsKeyOf from '@/util/is-key-of'

export const mutations: MutationTree<GcodePreviewState> = {
  /**
   * Reset state
   */
  setReset (state) {
    Object.assign(state, defaultState())
  },

  clearPreview (state, error = '') {
    // The live view releases ownership synchronously when the worker goes.
    // Make the reason available at that point, even on a same-turn replacement.
    Object.assign(state, { ...defaultState(), viewer: state.viewer, parserError: error })
  },

  setPreview (state, payload: Partial<GcodePreviewState>) {
    Object.assign(state, payload)
  },

  setViewerState (state, payload: Partial<ViewerOptions>) {
    for (const key of Object.keys(state.viewer)) {
      if (IsKeyOf(key, payload) && payload[key] !== undefined) {
        Vue.set(state.viewer, key, payload[key])
      }
    }
  },

  setParserProgress (state, payload: number) {
    state.parserProgress = payload
  }
}
