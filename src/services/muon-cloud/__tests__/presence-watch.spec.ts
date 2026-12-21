/** KAN-12455: presence is read again when the network changes, and every listener goes when the last page leaves. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CLOUD_NEARBY_REFRESH_MS, presenceState } from '../local-presence'
import { LINK_READ_GAP_MS, PRESENCE_CLOCK_MS, watchPresence } from '../presence-watch'

const discovery = vi.hoisted(() => ({
  invalidateCloudNearby: vi.fn(),
  refreshCloudNearby: vi.fn(async () => {}),
  refreshKnownPrinters: vi.fn(async () => {})
}))
vi.mock('../discovery', () => discovery)
const hosted = vi.hoisted(() => ({ forgetSecureReach: vi.fn() }))
vi.mock('@/services/secure-origin/hosted', () => ({ ...hosted, secureNameOf: () => null, knownReachable: () => false }))

const T0 = 1_800_000_000_000
let onLine = true
let visibility: DocumentVisibilityState = 'visible'
const link = new EventTarget()

function setOnLine (value: boolean) {
  onLine = value
  window.dispatchEvent(new Event(value ? 'online' : 'offline'))
}

function setVisible (value: DocumentVisibilityState) {
  visibility = value
  document.dispatchEvent(new Event('visibilitychange'))
}

const calls = () => ({
  invalidate: discovery.invalidateCloudNearby.mock.calls.length,
  nearby: discovery.refreshCloudNearby.mock.calls.length,
  known: discovery.refreshKnownPrinters.mock.calls.length
})

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(T0)
  onLine = true
  visibility = 'visible'
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => onLine)
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility)
  Object.defineProperty(navigator, 'connection', { configurable: true, value: link })
  Object.values(discovery).forEach(fn => fn.mockClear())
  hosted.forgetSecureReach.mockClear()
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  Reflect.deleteProperty(navigator, 'connection')
})

describe('watchPresence', () => {
  it('forgets what it knew and reads again when the network comes back', () => {
    const stop = watchPresence()
    setOnLine(true)
    expect(calls()).toEqual({ invalidate: 1, nearby: 1, known: 1 })
    expect(hosted.forgetSecureReach).toHaveBeenCalledTimes(1)
    stop()
  })

  it('forgets at once, and asks nothing, when the network goes', () => {
    const stop = watchPresence()
    setOnLine(false)
    expect(calls()).toEqual({ invalidate: 1, nearby: 0, known: 0 })
    setOnLine(true)
    expect(calls().nearby).toBe(1)
    stop()
  })

  it('reads again, and forgets nothing, when the connection changes (its speed moves as often as its network)', () => {
    const stop = watchPresence()
    link.dispatchEvent(new Event('change'))
    expect(calls()).toEqual({ invalidate: 0, nearby: 1, known: 1 })
    expect(hosted.forgetSecureReach).not.toHaveBeenCalled()
    stop()
  })

  it('reads once for a burst of connection changes, and not at all while hidden', () => {
    const stop = watchPresence()
    link.dispatchEvent(new Event('change'))
    link.dispatchEvent(new Event('change'))
    expect(calls().nearby).toBe(1)
    vi.advanceTimersByTime(LINK_READ_GAP_MS)
    setVisible('hidden')
    link.dispatchEvent(new Event('change'))
    expect(calls().nearby).toBe(1)
    stop()
  })

  it('asks nothing for a connection change while the browser has no network', () => {
    const stop = watchPresence()
    onLine = false
    link.dispatchEvent(new Event('change'))
    expect(calls()).toEqual({ invalidate: 0, nearby: 0, known: 0 })
    stop()
  })

  it('reads again when the tab is shown, and not when it is hidden', () => {
    const stop = watchPresence()
    setVisible('hidden')
    expect(calls().nearby).toBe(0)
    setVisible('visible')
    expect(calls().nearby).toBe(1)
    expect(calls().known).toBe(1)
    stop()
  })

  it('reads every refresh while shown, skips it hidden, and keeps the clock that lapses the list moving', () => {
    const stop = watchPresence()
    const before = presenceState.now
    vi.advanceTimersByTime(PRESENCE_CLOCK_MS)
    expect(presenceState.now).toBeGreaterThan(before)
    vi.advanceTimersByTime(CLOUD_NEARBY_REFRESH_MS - PRESENCE_CLOCK_MS)
    expect(calls().nearby).toBe(1)
    setVisible('hidden')
    vi.advanceTimersByTime(CLOUD_NEARBY_REFRESH_MS)
    expect(calls().nearby).toBe(1)
    stop()
  })

  it('removes every listener and timer when the last page leaves', () => {
    const first = watchPresence()
    const second = watchPresence()
    first()
    first()
    setOnLine(true)
    expect(calls().nearby).toBe(1)
    second()
    Object.values(discovery).forEach(fn => fn.mockClear())
    setOnLine(false)
    setOnLine(true)
    setVisible('visible')
    link.dispatchEvent(new Event('change'))
    vi.advanceTimersByTime(CLOUD_NEARBY_REFRESH_MS * 3)
    expect(calls()).toEqual({ invalidate: 0, nearby: 0, known: 0 })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('starts again after it was stopped', () => {
    watchPresence()()
    discovery.invalidateCloudNearby.mockClear()
    const stop = watchPresence()
    setOnLine(false)
    expect(calls().invalidate).toBe(1)
    stop()
  })
})
