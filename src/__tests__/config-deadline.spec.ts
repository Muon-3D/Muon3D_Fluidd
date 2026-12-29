import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { appInit, takePreloadedHostConfig } from '@/init'
import { httpClientActions } from '@/api/httpClientActions'
import store from '@/store'
import config from '../../public/config.json'

const script = readFileSync('index.html', 'utf8').match(/<script>([\s\S]*?)<\/script>/)![1]
const pending = () => new Promise<never>(() => {})

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(store, 'dispatch').mockResolvedValue(undefined)
})
afterEach(() => {
  window.__muonHostConfig = undefined
  vi.restoreAllMocks()
  vi.useRealTimers()
})

it('bounds even a preload handed over without its own timer', async () => {
  window.__muonHostConfig = pending()
  const answer = vi.fn()
  takePreloadedHostConfig().then(answer)
  await vi.advanceTimersByTimeAsync(8000)
  expect(answer).toHaveBeenCalledWith(null)
})

it.each(['headers', 'body'])('aborts stalled %s from parse time and takes only the fallback', async part => {
  let release!: (data: unknown) => void
  const held = new Promise(resolve => { release = resolve })
  const fetch = vi.fn<[string, RequestInit], Promise<unknown>>(async () =>
    part === 'headers' ? held : { ok: true, json: () => held })
  // eslint-disable-next-line no-new-func
  new Function('fetch', script)(fetch)
  const get = vi.spyOn(httpClientActions, 'get').mockResolvedValue({ data: config })
  await vi.advanceTimersByTimeAsync(7000)
  const result = appInit({ apiUrl: '', socketUrl: '' }, undefined, { isCurrent: () => false })
  await vi.advanceTimersByTimeAsync(999)
  expect(get).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  expect(get).toHaveBeenCalledOnce()
  expect(fetch.mock.calls[0][1].signal?.aborted).toBe(true)
  release(part === 'headers' ? { ok: true, json: async () => ({}) } : {})
  expect((await result).hostConfig).toEqual(config)
  expect(get).toHaveBeenCalledOnce()
})

it('aborts the only fallback and never initializes from a late answer', async () => {
  let release!: (data: unknown) => void
  const get = vi.spyOn(httpClientActions, 'get').mockImplementation(() => new Promise(resolve => { release = resolve }))
  const failed = vi.fn()
  const result = appInit().catch(failed)
  await vi.advanceTimersByTimeAsync(8000)
  expect(failed).toHaveBeenCalledOnce()
  expect(get.mock.calls[0][1]?.signal?.aborted).toBe(true)
  release({ data: config })
  await result
  expect(get).toHaveBeenCalledOnce()
  expect(store.dispatch).toHaveBeenCalledTimes(1) // reset only
})

it('rejects a non-config response before using any settings', async () => {
  vi.spyOn(httpClientActions, 'get').mockResolvedValue({ data: [] })
  await expect(appInit()).rejects.toThrow('Unable to load host configuration')
})

it('never infers a missing host mode from a partial file', async () => {
  const partial = { endpoints: [], blacklist: [] }
  window.__muonHostConfig = Promise.resolve(partial as unknown as typeof config)
  const get = vi.spyOn(httpClientActions, 'get').mockResolvedValue({ data: partial })
  await expect(appInit({ apiUrl: '', socketUrl: '' }, undefined, { isCurrent: () => false })).rejects.toThrow('Unable to load host configuration')
  expect(get).toHaveBeenCalledOnce()
  expect(store.dispatch).toHaveBeenCalledTimes(1)
})
