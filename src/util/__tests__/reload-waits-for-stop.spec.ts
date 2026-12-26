import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Vue from 'vue'
import {
  CANCEL_AFTER_MS, FAIL_AFTER_MS,
  dismissStop, emergencyStop, stopRunning, stopState, useStopRoutes, type StopAnswer
} from '@/services/control/emergency-stop'
import startup from '../../../vite.config.startup'
import { handleStaleChunk } from '../asset-recovery'

// KAN-13866: a page file that can't be fetched loads the page afresh. A stop's later tries and its answer live in the page,
// so that waits for both. The start script is the built page's own text, the stop is the real one.

const socketActions = vi.hoisted(() => ({ printerEmergencyStop: vi.fn() }))
vi.mock('@/api/socketActions', () => ({ SocketActions: socketActions }))

const UPDATE_MS = 3000
const $store = {
  state: { config: { apiUrl: 'http://hazel.local', uiSettings: { general: {} } }, socket: { stalled: false } },
  getters: { 'config/getDisplayName': 'muon-hazel-1234' }
}
const never = () => new Promise<never>(() => { /* no answer */ })
const socketBefore = Vue.$socket
const way = vi.fn<[AbortSignal], Promise<StopAnswer>>()
let reload: ReturnType<typeof vi.fn>
let store: Record<string, string>

/** Runs the built page's start script with a window of its own, and hands its recovery to this one. */
function startPage () {
  const html = (startup() as any).transformIndexHtml.handler('<head></head><body></body>', {}) as string
  const script = html.match(/<script>([\s\S]*)<\/script>/)![1].replace('import(ENTRY)', 'new Promise(function () {})')
  const page = {
    sessionStorage: { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v } },
    location: { href: 'https://control.muon3d.com/boxwood-367a', reload },
    history: { state: null, replaceState: () => {} }
  } as any
  // A service worker that does not answer: the script gives it 3 seconds.
  const navigator = { serviceWorker: { getRegistrations: never } }
  // eslint-disable-next-line no-new-func
  new Function('window', 'navigator', script)(page, navigator)
  ;(window as any).muonAssetRecovery = page.muonAssetRecovery
}

const fileFails = () => handleStaleChunk(() => { throw new Error('a build has the start script') })
/** Any of the stop's buttons. */
const press = () => { emergencyStop({ $store } as never) }

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubEnv('DEV', false)
  reload = vi.fn()
  store = {}
  startPage()
  Vue.$socket = { connection: { readyState: 1 }, retryNow: vi.fn(), replaceIfSilentSince: vi.fn() } as never
  socketActions.printerEmergencyStop.mockImplementation(never)
  way.mockImplementation(never)
  useStopRoutes({ connected: () => ({ id: 'hazel' }), pagePrinter: () => undefined, whoIsAt: async () => ({ who: 'this' as const }), ways: () => [{ send: way }] } as never)
})

afterEach(async () => {
  await vi.advanceTimersByTimeAsync(CANCEL_AFTER_MS + 1000)
  dismissStop()
  useStopRoutes(null)
  Vue.$socket = socketBefore
  Reflect.deleteProperty(window, 'muonAssetRecovery')
  vi.unstubAllEnvs()
  vi.clearAllMocks()
  vi.useRealTimers()
})

describe('a page file that cannot be fetched (KAN-13866)', () => {
  it('no stop: the page is loaded afresh as before, once its worker has had its time', async () => {
    expect(fileFails()).toBe(true)
    await vi.advanceTimersByTimeAsync(UPDATE_MS - 1)
    expect(reload).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(reload).toHaveBeenCalledOnce()
  })

  it('a stop under way: no reload until the printer has answered and that has been on the page', async () => {
    let answer: (value: unknown) => void = () => {}
    socketActions.printerEmergencyStop.mockReturnValue(new Promise(resolve => { answer = resolve }))
    press()
    expect(fileFails()).toBe(true)
    await vi.advanceTimersByTimeAsync(UPDATE_MS + 1000)
    expect(stopRunning()).toBe(true)
    expect(reload).not.toHaveBeenCalled()
    answer({ result: 'ok' })
    await vi.advanceTimersByTimeAsync(CANCEL_AFTER_MS)
    expect(stopState.phase).toBe('stopped')
    expect(reload).not.toHaveBeenCalled()
    dismissStop() // StopNotice, after its seconds
    await vi.advanceTimersByTimeAsync(250)
    expect(reload).toHaveBeenCalledOnce()
  })

  it('a stop that did not get there: the words stay, with "Try again", until they are closed', async () => {
    press()
    fileFails()
    await vi.advanceTimersByTimeAsync(CANCEL_AFTER_MS + 20_000)
    expect(stopRunning()).toBe(false)
    expect(stopState.phase).toBe('failed')
    expect(reload).not.toHaveBeenCalled()
    dismissStop()
    await vi.advanceTimersByTimeAsync(250)
    expect(reload).toHaveBeenCalledOnce()
  })

  it('pressed while the worker is still being asked: the reload already on its way waits too', async () => {
    fileFails()
    await vi.advanceTimersByTimeAsync(UPDATE_MS - 1)
    press()
    await vi.advanceTimersByTimeAsync(CANCEL_AFTER_MS)
    expect(reload).not.toHaveBeenCalled()
  })

  it('the stop never waits: it is sent in the press itself, whatever the reload is doing', () => {
    fileFails()
    press()
    expect(socketActions.printerEmergencyStop).toHaveBeenCalledOnce()
    expect(way).toHaveBeenCalledOnce()
  })

  it('a stop pressed again and again, and words nobody closes: it waits as long as that lasts', async () => {
    press()
    fileFails()
    for (let i = 0; i < 30; i++) {
      await vi.advanceTimersByTimeAsync(CANCEL_AFTER_MS - 1000)
      press()
    }
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    expect(reload).not.toHaveBeenCalled()
    dismissStop()
    await vi.advanceTimersByTimeAsync(250)
    expect(reload).toHaveBeenCalledOnce()
  })

  it('after a wait there is still one reload in 60 seconds, counted from the reload', async () => {
    press()
    fileFails()
    await vi.advanceTimersByTimeAsync(FAIL_AFTER_MS + 50_000)
    dismissStop()
    await vi.advanceTimersByTimeAsync(250)
    expect(reload).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(30_000)
    expect(fileFails()).toBe(false)
  })
})
