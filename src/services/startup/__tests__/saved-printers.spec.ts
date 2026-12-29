import type Vue from 'vue'
import { afterEach, expect, it, vi } from 'vitest'

vi.mock('@/App.vue', () => ({ default: {} }))
vi.mock('@/router', () => ({ default: { onReady: vi.fn() } }))
vi.mock('@/init', () => ({ appInit: vi.fn() }))
vi.mock('@/services/startup/idle', () => ({ afterFirstPaint: vi.fn(), fetchFirstPage: vi.fn() }))
vi.mock('@/services/startup/session-start', () => ({ startSession: vi.fn() }))

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  vi.resetModules()
})

it.each(['slow open', 'rejection', 'blocked'])('keeps the first read behind both gates without delaying mount (%s)', async scenario => {
  const { default: Vue } = await import('vue')
  const { startSession } = await import('../session-start')
  const store = await import('@/services/foreign-printers/store')
  const { foreignRegistry } = await import('@/services/foreign-printers/registry')
  const { appInit } = await import('@/init')
  const cloud = await import('@/services/muon-cloud/state')
  vi.spyOn(cloud, 'initCloud').mockImplementation(() => new Promise(() => {}))
  const pages = await import('@/services/printer-pages')
  vi.spyOn(pages, 'installPrinterPages').mockImplementation(() => {})
  const mounted = vi.fn()
  vi.spyOn(Vue.prototype, '$mount').mockImplementation(function (this: Vue) {
    mounted(foreignRegistry.records.map(row => row.id), foreignRegistry.loading)
    return this
  })
  let finish!: () => void
  const known = new Promise<void>(resolve => { finish = resolve })
  vi.mocked(startSession).mockReturnValue({ known, checked: Promise.resolve() })
  let initialized!: () => void
  vi.mocked(appInit).mockImplementation(() => new Promise(resolve => {
    initialized = () => resolve({ apiConfig: { apiUrl: '', socketUrl: '' } })
  }))
  const read = vi.spyOn(store, 'readForeignOutcome')
  if (scenario === 'rejection') read.mockRejectedValueOnce(new Error('failed'))
  const getAll = vi.fn(() => {
    const request = { result: [{ id: 'saved' }], onsuccess: () => {} }
    setTimeout(() => request.onsuccess(), 0)
    return request
  })
  const open = vi.fn(() => {
    const request = { result: { transaction: () => ({ objectStore: () => ({ getAll }) }) }, onsuccess: () => {} }
    if (scenario === 'slow open') setTimeout(() => request.onsuccess(), 450)
    return request
  })
  vi.stubGlobal('indexedDB', { open })
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  await import('@/main')
  expect(read).toHaveBeenCalledOnce()
  expect(foreignRegistry.unreadable).toBe(false)
  expect(foreignRegistry.records).toEqual([])
  expect(appInit).not.toHaveBeenCalled()
  finish()
  await known
  expect(appInit).toHaveBeenCalledOnce()
  await vi.advanceTimersByTimeAsync(scenario === 'blocked' ? 299 : 1200)
  expect(foreignRegistry.records).toEqual([])
  expect(read).toHaveBeenCalledOnce()
  expect(mounted).not.toHaveBeenCalled()
  initialized()
  await vi.advanceTimersByTimeAsync(0)
  if (scenario === 'blocked') {
    expect(mounted).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(mounted).toHaveBeenCalledWith([], true)
  } else {
    expect(mounted).toHaveBeenCalledWith(scenario === 'slow open' ? ['saved'] : [], false)
    expect(read).toHaveBeenCalledOnce()
  }
})
