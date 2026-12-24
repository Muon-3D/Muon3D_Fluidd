import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import App from '@/App.vue'
import { cloudState } from '@/services/muon-cloud/state'
import { localSession } from '@/services/muon-cloud/local-session'
import { MANAGED_API_URL } from '@/services/muon-cloud/origin'
import { createAfterPrintRunner } from '@/services/updates/after-print-run'
import { loadAfterPrint, queueAfterPrint, afterPrint } from '@/services/updates/after-print'
import { onlyWhileOpen, openConnectionKey } from '@/services/updates/watched-printer'
import { stopWatching, updateWatch } from '@/services/updates/watch'

const A = 'http://192.0.2.10'
const B = 'http://192.0.2.20'
const READY = { update_available: true, current_version: '1', target_version: '2' }
const { methods } = (App as any).options

/** The page connected to `apiUrl`, with the update watch still on printer A. */
function page (http: { get: any, post: any }) {
  const context: any = {
    $store: { state: { config: { apiUrl: A } } },
    $httpClient: http,
    printerState: 'complete',
    socketConnected: true,
    klippyConnected: true,
    get openConnection () { return openConnectionKey(this.$store.state.config.apiUrl) }
  }
  context.watchedConnection = context.openConnection
  context.watchedIsOpen = methods.watchedIsOpen
  const checked = onlyWhileOpen(() => context.$httpClient, () => context.watchedIsOpen())
  context.afterPrintRunner = createAfterPrintRunner({
    post: checked.post, status: async () => (await checked.get('/status')).data, fallback: vi.fn(), started: vi.fn(), notify: vi.fn()
  })
  return context
}

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  Object.assign(updateWatch, { printer: 'walnut-0001', answered: true, status: READY })
  queueAfterPrint('walnut-0001', { from: '1', to: '2', file: 'part.gcode', at: Date.now() })
})
afterEach(() => { stopWatching(); cloudState.activePrinterId = null; localSession.instance = null; vi.useRealTimers() })

it('sends nothing to another printer that connects off its own page, and keeps the queued install', () => {
  const http = { get: vi.fn(), post: vi.fn() }
  const app = page(http)
  app.$store.state.config.apiUrl = B
  methods.onAfterPrint.call(app)
  expect(http.post).not.toHaveBeenCalled()
  afterPrint.printer = ''
  expect(loadAfterPrint('walnut-0001')).toMatchObject({ to: '2' })
})

it('does not let another printer\'s state drop the queued install', () => {
  const app = page({ get: vi.fn(), post: vi.fn() })
  app.$store.state.config.apiUrl = B
  updateWatch.status = { ...READY, update_available: false } as any
  methods.onAfterPrint.call(app)
  expect(afterPrint.queued).toMatchObject({ to: '2' })
})

it('sends it to the printer it was queued for once that one is connected again', async () => {
  const http = { get: vi.fn().mockResolvedValue({ status: 200, data: READY }), post: vi.fn().mockResolvedValue({ status: 200, data: { state: 'installing' } }) }
  const app = page(http)
  app.$store.state.config.apiUrl = B
  methods.onAfterPrint.call(app)
  app.$store.state.config.apiUrl = A
  methods.onAfterPrint.call(app)
  await vi.advanceTimersByTimeAsync(0)
  expect(http.post).toHaveBeenCalledTimes(1)
})

it('sends nothing more when the printer is switched while it waits for the knob', async () => {
  const http = { get: vi.fn().mockResolvedValue({ status: 200, data: READY }), post: vi.fn().mockResolvedValue({ status: 202, data: { consent_required: true, challenge_id: 'c1' } }) }
  const app = page(http)
  methods.onAfterPrint.call(app)
  await vi.advanceTimersByTimeAsync(0)
  expect(http.post).toHaveBeenCalledTimes(1)
  http.get.mockClear()
  app.$store.state.config.apiUrl = B
  await vi.advanceTimersByTimeAsync(5 * 60 * 1000)
  expect(http.post).toHaveBeenCalledTimes(1)
  expect(http.get).not.toHaveBeenCalled()
})

it('tells two printers apart that are opened through the same address', () => {
  cloudState.activePrinterId = 'aaaa'
  const first = openConnectionKey(MANAGED_API_URL)
  cloudState.activePrinterId = 'bbbb'
  expect(openConnectionKey(MANAGED_API_URL)).not.toBe(first)
})

it('is still the same printer when a reconnect fills in its id later', () => {
  const before = openConnectionKey(A)
  localSession.instance = { name: 'Walnut', apiUrl: A, socketUrl: '', active: true, endpointId: 'aaaa' }
  expect(openConnectionKey(`${A}/`)).toBe(before)
})
