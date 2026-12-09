import { afterEach, describe, expect, it, vi } from 'vitest'
import JobReadyDialog from '../JobReadyDialog.vue'

const options = (JobReadyDialog as any).options

describe('JobReadyDialog uploaded file lookup', () => {
  afterEach(() => { vi.restoreAllMocks() })

  it.each(['part.gcode', 'parts/part.gcode', 'parts/small/part.gcode'])('loads and finds %s in its actual folder', (filename) => {
    const directory = options.computed.jobDirectory.get.call({ root: 'gcodes', filename })
    const path = filename.split('/').slice(0, -1).join('/')
    expect(directory).toBe(path ? `gcodes/${path}` : 'gcodes')
    // The mixin's loadFiles asks for listPath: the file's own folder.
    expect(options.computed.listPath.get.call({ jobDirectory: directory })).toBe(directory)
    const file = { type: 'file', filename: 'part.gcode', path }
    const lookup = vi.fn(() => [file])
    const toJobFile = vi.fn((file) => ({ path: [file.path, file.filename].filter(Boolean).join('/') }))
    const job = options.computed.job.get.call({ filename, jobDirectory: directory, $store: { getters: { 'files/getDirectory': lookup } }, toJobFile })
    expect(lookup).toHaveBeenCalledWith(directory)
    expect(job).toEqual({ path: filename })
    expect(toJobFile).toHaveBeenCalledWith(file)
  })

  it.each([{ entries: undefined }, { entries: [] }, { entries: [{ type: 'directory', filename: 'part.gcode' }] }])('does not offer a missing file: %j', ({ entries }) => {
    const job = options.computed.job.get.call({
      filename: 'parts/part.gcode',
      jobDirectory: 'gcodes/parts',
      $store: { getters: { 'files/getDirectory': () => entries } },
      toJobFile: vi.fn()
    })
    expect(job).toBeNull()
  })

  it('does not offer a stored model as a print job', () => {
    const job = options.computed.job.get.call({
      filename: 'parts/part.3mf',
      jobDirectory: 'gcodes/parts',
      $store: { getters: { 'files/getDirectory': () => [{ type: 'file', filename: 'part.3mf' }] } },
      toJobFile: vi.fn()
    })
    expect(job).toBeNull()
  })

  it('says the folder is empty when it answered with nothing, and never keeps the spinner then (KAN-9461)', () => {
    const ctx = (entries: unknown, over: Record<string, unknown> = {}) => ({
      jobDirectory: 'gcodes',
      listLoaded: !!entries,
      listBusy: false,
      job: null,
      $store: { getters: { 'files/getDirectory': () => entries } },
      ...over
    })
    expect(options.computed.listEmpty.get.call(ctx([]))).toBe(true)
    expect(options.computed.listEmpty.get.call(ctx([{ type: 'file', filename: 'a.gcode' }]))).toBe(false)
    expect(options.computed.listedMissing.get.call(ctx([]))).toBe(true)
    // Still being asked again: not "missing" yet.
    expect(options.computed.listedMissing.get.call(ctx([], { listBusy: true }))).toBe(false)
    // Never listed: neither empty nor missing (the spinner, then the timeout's error).
    expect(options.computed.listedMissing.get.call(ctx(undefined))).toBe(false)
  })
})
