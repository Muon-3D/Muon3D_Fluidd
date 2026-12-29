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

it.each([null, [], '<html>', false, 1])('rejects %j on both reads before using any settings', async data => {
  window.__muonHostConfig = Promise.resolve(data as unknown as typeof config)
  const get = vi.spyOn(httpClientActions, 'get').mockResolvedValue({ data })
  await expect(appInit()).rejects.toThrow('Unable to load host configuration')
  expect(get).toHaveBeenCalledOnce()
  expect(store.dispatch).toHaveBeenCalledTimes(1)
})

for (const source of ['preload', 'fallback']) {
  it.each([
    {}, { endpoints: [] }, { hosted: true }, { hosted: false },
    { endpoints: [], blacklist: [] },
    { endpoints: 'edited', blacklist: 'edited', hosted: false }
  ])('initializes from %j on ' + source + ' without requiring a host mode or lists', async data => {
    if (source === 'preload') window.__muonHostConfig = Promise.resolve(data as unknown as typeof config)
    const get = vi.spyOn(httpClientActions, 'get').mockResolvedValue({ data })
    const result = await appInit({ apiUrl: '', socketUrl: '' }, undefined, { isCurrent: () => false })
    expect(get).toHaveBeenCalledTimes(source === 'preload' ? 0 : 1)
    expect(result.hostConfig.hosted).toBe('hosted' in data ? data.hosted : undefined)
    expect(result.hostConfig.endpoints).toEqual([])
    expect(result.hostConfig.blacklist).toEqual([])
    expect(store.dispatch).toHaveBeenCalledWith('init', expect.objectContaining({ hostConfig: result.hostConfig }))
  })
}

it('hands over an edited object as supplied, including legacy list values', async () => {
  const data = { endpoints: 'edited', blacklist: 'edited' }
  window.__muonHostConfig = Promise.resolve(data as unknown as typeof config)
  expect(await takePreloadedHostConfig()).toEqual(data)
})

it('retains string entries from edited lists without converting other values into hosts', async () => {
  const data = { blacklist: ['excluded', null], endpoints: [false], hosted: false }
  window.__muonHostConfig = Promise.resolve(data as unknown as typeof config)
  const get = vi.spyOn(httpClientActions, 'get').mockResolvedValue({ data })
  const result = await appInit({ apiUrl: '', socketUrl: '' }, undefined, { isCurrent: () => false })
  expect(get).not.toHaveBeenCalled()
  expect(result.hostConfig.blacklist).toEqual(['excluded'])
  expect(result.hostConfig.endpoints).toEqual([])
})

it.each([
  { blacklist: ['excluded'], hosted: false },
  { blacklist: ['excluded'], hosted: true, themePresets: [] }
])('keeps older host settings without an endpoints field: %j', async data => {
  window.__muonHostConfig = Promise.resolve(data as unknown as typeof config)
  const get = vi.spyOn(httpClientActions, 'get').mockResolvedValue({ data })
  const result = await appInit({ apiUrl: '', socketUrl: '' }, undefined, { isCurrent: () => false })
  expect(get).not.toHaveBeenCalled()
  expect(result.hostConfig).toEqual({ ...data, endpoints: [] })
})

it('reports completed init steps while a later step is still waiting', async () => {
  const progress = vi.fn()
  window.muonStartup = { pending: () => true, progress, mount: vi.fn(), giveUp: vi.fn() }
  window.__muonHostConfig = Promise.resolve(config)
  let release!: () => void
  const held = new Promise<void>(resolve => { release = resolve })
  vi.mocked(store.dispatch).mockImplementation(async action => {
    if (action === 'auth/initAuth') await held
  })
  const result = appInit({ apiUrl: '', socketUrl: '' }, undefined, { isCurrent: () => false })
  try {
    await vi.advanceTimersByTimeAsync(0)
    expect(store.dispatch).toHaveBeenCalledWith('auth/initAuth')
    expect(progress).toHaveBeenCalled()
    progress.mockClear()
    release()
    await result
    expect(progress).toHaveBeenCalled()
  } finally {
    release()
    await result
    delete window.muonStartup
  }
})
