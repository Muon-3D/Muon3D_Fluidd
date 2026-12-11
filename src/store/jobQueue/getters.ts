import type { GetterTree } from 'vuex'
import type { JobQueueState } from './types'
import type { RootState } from '../types'

export const getters: GetterTree<JobQueueState, RootState> = {
  getQueuedJobs: (state) => {
    return state.queued_jobs
  }
}
