import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import Vue from 'vue'
import { appInit } from '@/init'
import { httpClientActions } from '@/api/httpClientActions'
import { FiltersPlugin } from '@/plugins/filters'
import { HttpClientPlugin } from '@/plugins/httpClient'
import store from '@/store'

vi.mock('@/aux_api/useAuxApi', () => ({ setAuxApiBasePath: vi.fn() }))
vi.mock('@/router', () => ({ default: { currentRoute: { path: '/', params: {} }, replace: vi.fn(async () => {}) } }))
vi.mock('@/services/printer-pages', () => ({
  activeSlug: () => null,
  isActiveSlug: () => false,
  learnActiveIdentity: vi.fn(async () => null),
  correctAddress: vi.fn()
}))

const host = { endpoints: [], blacklist: [], hosted: false, themePresets: [] }
const read = vi.fn()
const unauthorized = Object.assign(new Error('Unauthorized'), { isAxiosError: true, response: { status: 401 } })

beforeEach(() => {
  Vue.use(FiltersPlugin)
  Vue.use(HttpClientPlugin, { store })
  Vue.$colorset = { forceResetAll: vi.fn() } as never
  Vue.$socket = { close: vi.fn() } as never
  const saved = { ...Vue.$filters.getApiUrls(location.origin), active: true }
  localStorage.setItem('appInstances', JSON.stringify([saved]))
  vi.stubGlobal('fetch', read)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.clear()
  read.mockReset()
})

it('starts one list read beside the first settings read and publishes only after local instances', async () => {
  const changes: string[] = []
  const unsubscribe = store.subscribe(({ type }) => changes.push(type))
  let finish!: (reason: unknown) => void
  const settings = new Promise<never>((resolve, reject) => { finish = reject })
  const database = vi.spyOn(httpClientActions, 'serverDatabaseItemGet').mockReturnValue(settings)
  read.mockResolvedValue(new Response(JSON.stringify({ version: 1, printers: [] })))
  const loading = appInit(undefined, host)
  try {
    await vi.waitFor(() => expect(database).toHaveBeenCalledOnce())
    expect(read).toHaveBeenCalledOnce()
    expect(read).toHaveBeenCalledWith('/muon/lan-printers.json', expect.objectContaining({ cache: 'no-store', redirect: 'error' }))
    expect(changes).not.toContain('config/setLanInstances')
  } finally {
    finish(unauthorized)
    await loading
    unsubscribe()
  }
  expect(read).toHaveBeenCalledOnce()
  expect(changes.filter(name => ['config/setInitInstances', 'config/setLanInstances'].includes(name)))
    .toEqual(['config/setInitInstances', 'config/setLanInstances'])
})

it('also starts the list beside settings when the host supplies the first endpoint', async () => {
  localStorage.removeItem('appInstances')
  let finish!: (reason: unknown) => void
  const settings = new Promise<never>((resolve, reject) => { finish = reject })
  const database = vi.spyOn(httpClientActions, 'serverDatabaseItemGet').mockReturnValue(settings)
  read.mockResolvedValue(new Response(JSON.stringify({ version: 1, printers: [] })))
  const loading = appInit(undefined, { ...host, endpoints: [location.origin] })
  try {
    await vi.waitFor(() => expect(database).toHaveBeenCalledOnce())
    expect(read).toHaveBeenCalledOnce()
  } finally {
    finish(unauthorized)
    await loading
  }
  expect(read).toHaveBeenCalledOnce()
})

it('does not advance a later switch or repeat a failed read', async () => {
  const database = vi.spyOn(httpClientActions, 'serverDatabaseItemGet')
    .mockRejectedValue(unauthorized)
  read.mockRejectedValue(new Error('no list'))
  await appInit(undefined, host)
  expect(read).toHaveBeenCalledOnce()
  let finish!: (reason: unknown) => void
  database.mockReturnValueOnce(new Promise<never>((resolve, reject) => { finish = reject }))
  const switching = appInit(Vue.$filters.getApiUrls(location.origin), host)
  try {
    await vi.waitFor(() => expect(database).toHaveBeenCalledTimes(2))
    expect(read).toHaveBeenCalledOnce()
  } finally {
    finish(unauthorized)
    await switching
  }
  expect(read).toHaveBeenCalledTimes(2)
  expect(database.mock.invocationCallOrder[1]).toBeLessThan(read.mock.invocationCallOrder[1])
})

it('keeps the list deadline independent of the database and reads afresh for the next search', async () => {
  vi.useFakeTimers()
  try {
    const { LAN_PRINTERS_TIMEOUT_MS } = await import('@/store/config/actions')
    const delay = LAN_PRINTERS_TIMEOUT_MS / 2
    read.mockImplementationOnce((_path: string, options: RequestInit) => new Promise<never>((resolve, reject) => {
      options.signal?.addEventListener('abort', () => reject(new Error('timed out')))
    }))
    vi.spyOn(httpClientActions, 'serverDatabaseItemGet').mockImplementation(() => new Promise<never>((resolve, reject) => {
      setTimeout(() => reject(unauthorized), delay)
    }))
    const opened = vi.fn()
    const loading = appInit(undefined, host).then(opened)
    await vi.advanceTimersByTimeAsync(LAN_PRINTERS_TIMEOUT_MS - 1)
    expect(opened).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(opened).toHaveBeenCalledOnce()
    await loading
    read.mockResolvedValueOnce(new Response(JSON.stringify({ version: 1, printers: [] })))
    expect(await store.dispatch('config/discoverLanInstances')).toBe(true)
    expect(read).toHaveBeenCalledTimes(2)
  } finally {
    vi.useRealTimers()
  }
})
