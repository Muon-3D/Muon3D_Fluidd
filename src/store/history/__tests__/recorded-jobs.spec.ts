import Vue from 'vue'
import { expect, it, vi } from 'vitest'
import { Globals } from '@/globals'
import { mutations } from '../mutations'
import { defaultState } from '../state'
import type { HistoryItem } from '../types'

const job = (id: number): HistoryItem => ({
  job_id: String(id),
  filename: 'test.gcode',
  exists: true,
  status: 'in_progress',
  start_time: 1,
  end_time: null,
  filament_used: 0,
  print_duration: 0,
  total_duration: 0,
  metadata: { thumbnails: [{ relative_path: 'preview', height: 2, width: 2, size: 4 }] }
})

it('observes job list changes without tracking every field and thumbnail', async () => {
  const state = Vue.observable(defaultState())
  const vm = new Vue()
  const changed = vi.fn()
  vm.$watch(() => state.jobs, changed, { deep: true })
  try {
    const count = Globals.JOB_HISTORY_LOAD
    const jobs = Array.from({ length: count }, (_, index) => job(index))
    mutations.setHistoryList(state, { jobs, count })
    await vm.$nextTick()
    expect(changed).toHaveBeenCalledOnce()
    const fields = state.jobs.flatMap(row => Object.values(Object.getOwnPropertyDescriptors(row)))
    expect(fields.filter(field => field.get).length).toBe(0)
    expect(state.jobs[0].metadata).not.toHaveProperty('__ob__')
    expect(Object.isFrozen(jobs[0])).toBe(false)
    mutations.setAddHistory(state, job(count))
    await vm.$nextTick()
    expect(state.count).toBe(count + 1)
    expect(Object.isFrozen(state.jobs[count])).toBe(true)
    mutations.setUpdateHistory(state, { ...job(count), status: 'completed' })
    await vm.$nextTick()
    expect(state.jobs[count].status).toBe('completed')
    expect(Object.isFrozen(state.jobs[count])).toBe(true)
    mutations.setClearHistoryThumbnails(state, String(count))
    await vm.$nextTick()
    expect(state.jobs[count].metadata?.thumbnails).toEqual([])
    expect(Object.isFrozen(state.jobs[count])).toBe(true)
    mutations.setDeleteJob(state, [String(count)])
    await vm.$nextTick()
    expect(state.jobs).toHaveLength(count)
    expect(changed).toHaveBeenCalledTimes(5)
  } finally {
    vm.$destroy()
  }
})

it('replaces the yearly snapshot without observing its individual jobs', () => {
  const state = Vue.observable(defaultState())
  const jobs = [job(1)]
  mutations.setYearJobs(state, { jobs })
  expect(state.yearJobs?.[0]).not.toHaveProperty('__ob__')
  expect(Object.isFrozen(jobs)).toBe(false)
  mutations.setYearJobs(state, { jobs: [job(2)] })
  expect(state.yearJobs?.[0].job_id).toBe('2')
  mutations.setReset(state)
  expect(state.yearJobs).toEqual([])
})
