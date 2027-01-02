import Vue from 'vue'
import type { MutationTree } from 'vuex'
import { defaultState } from './state'
import { dayKey } from '@/services/history/year-range'
import type { HistoryItem, HistoryState } from './types'

// Jobs are replaced by id. Only the list needs to be reactive, not the metadata on each row.
const recorded = (job: HistoryItem) => Object.freeze({ ...job })

export const mutations: MutationTree<HistoryState> = {
  /**
   * Reset state
   */
  setReset (state) {
    Object.assign(state, defaultState())
  },

  /**
   * Applies currently known history totals
   */
  setHistoryTotals (state, payload: HistoryState) {
    if (payload) Vue.set(state, 'job_totals', payload.job_totals)
  },

  /**
   * Applies history list
   */
  setHistoryList (state, payload: HistoryState) {
    if (payload.jobs !== undefined) {
      Vue.set(state, 'jobs', Array.isArray(payload.jobs) ? payload.jobs.map(recorded) : payload.jobs)
    }
    if (payload.count !== undefined) Vue.set(state, 'count', payload.count)
  },

  /**
   * Applies the last year of jobs (the year grid), apart from the list.
   */
  setYearJobs (state, payload: { jobs?: HistoryItem[], count?: number }) {
    if (!payload || !Array.isArray(payload.jobs)) {
      // A reply with no list is a failed one.
      Vue.set(state, 'yearStatus', 'error')
      return
    }
    // The year is replaced as a whole, never appended to.
    Vue.set(state, 'yearJobs', Object.freeze(payload.jobs.slice()))
    Vue.set(state, 'yearCount', Number(payload.count) || payload.jobs.length)
    Vue.set(state, 'yearDay', dayKey(new Date()))
    Vue.set(state, 'yearStatus', 'ready')
  },

  /**
   * Where the year's request is.
   */
  setYearStatus (state, status: 'idle' | 'loading' | 'ready' | 'error') {
    Vue.set(state, 'yearStatus', status)
  },

  /**
   * Adds a history item.
   */
  setAddHistory (state, payload: HistoryItem) {
    if (payload) {
      state.jobs.push(recorded(payload))
      state.count++
    }
  },

  /**
   * Updates a history item.
   */
  setUpdateHistory (state, payload: HistoryItem) {
    if (payload) {
      const i = state.jobs.findIndex(job => job.job_id === payload.job_id)
      if (i >= 0) {
        Vue.set(state.jobs, i, recorded(payload))
      }
    }
  },

  setClearHistoryThumbnails (state, payload: string) {
    if (payload) {
      const i = state.jobs.findIndex(job => job.job_id === payload)
      if (i >= 0) {
        const job = state.jobs[i]
        Vue.set(state.jobs, i, Object.freeze({
          ...job,
          metadata: {
            ...job.metadata,
            thumbnails: []
          }
        }))
      }
    }
  },

  setDeleteJob (state, payload: string[]) {
    if (payload) {
      payload.forEach((job_id) => {
        const i = state.jobs.findIndex(job => job.job_id === job_id)
        if (i >= 0) state.jobs.splice(i, 1)
      })
    }
  }
}
