/**
 * KAN-13765: on 24 Dec 2026 one opening over Bluetooth in two showed the printer's state 5 s later than the others, with
 * nothing outstanding on the radio: the page waited for its own server's list of printers, which nobody needed for it.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import store from '@/store'
import { MANAGED_API_URL, MANAGED_SOCKET_URL } from '@/services/muon-cloud/origin'

const init = (apiUrl: string, socketUrl: string) =>
  store.dispatch('init', { apiConfig: { apiUrl, socketUrl }, hostConfig: { endpoints: [], blacklist: [], themePresets: [], locales: [] }, apiConnected: true, apiAuthenticated: true })

beforeEach(() => {
  vi.useFakeTimers()
  // The file that never answers.
  vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})))
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it.each([
  ['over Bluetooth or the cloud the page does not wait for it', MANAGED_API_URL, MANAGED_SOCKET_URL, true],
  ['at a printer\'s own address it does, as before', 'http://192.168.1.20', 'ws://192.168.1.20/websocket', false]
])('%s', async (_what, apiUrl, socketUrl, done) => {
  let over = false
  init(apiUrl, socketUrl).then(() => { over = true }, () => { over = true })
  await vi.advanceTimersByTimeAsync(1_000)
  expect(over).toBe(done)
})
