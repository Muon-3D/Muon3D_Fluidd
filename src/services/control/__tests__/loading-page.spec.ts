import { afterEach, describe, expect, it, vi } from 'vitest'
import { computed, nextTick, ref } from 'vue'
import { WAIT_SAYS_MS } from '@/services/connection/view'
import { forgetLoadingClock, loadingPage, onLoadingPage, setLoadingPage, waitedFor, watchPageStands } from '../loading-page'

const screen = {}

afterEach(() => {
  setLoadingPage(screen, false)
  loadingPage.pageStands = false
  forgetLoadingClock()
  vi.useRealTimers()
})

describe('KAN-15082 the loading page to the top bar', () => {
  it('KAN-15082: a loading screen that says so is a loading page', () => {
    setLoadingPage(screen, true)
    expect(onLoadingPage()).toBe(true)
  })

  it('KAN-15082: a screen still counted after the clock ends cannot hide the stop', () => {
    const loading = computed(onLoadingPage)
    setLoadingPage(screen, true, ['p1'])
    expect(loading.value).toBe(true)
    forgetLoadingClock()
    expect(loadingPage.count).toBe(1)
    expect(loading.value).toBe(false)
  })

  it('KAN-15082: once the printer\'s page itself stands, a count left over takes nothing away', () => {
    setLoadingPage(screen, true)
    loadingPage.pageStands = true
    expect(onLoadingPage()).toBe(false)
  })

  it('KAN-15082: no screen says so: no loading page, whatever stands', () => {
    expect(onLoadingPage()).toBe(false)
    loadingPage.pageStands = true
    expect(onLoadingPage()).toBe(false)
  })

  it('KAN-15082: the page restores the stop synchronously before the loading screen leaves', async () => {
    vi.useFakeTimers()
    const page = ref(false)
    const unwatch = watchPageStands(() => page.value)
    try {
      setLoadingPage(screen, true, ['p1'])
      vi.advanceTimersByTime(WAIT_SAYS_MS - 1)
      page.value = true
      expect(onLoadingPage()).toBe(false)
      // A transient page during a handover must not reset the clock.
      page.value = false
      expect(onLoadingPage()).toBe(true)
      await nextTick()
      vi.advanceTimersByTime(1)
      expect(onLoadingPage()).toBe(false)
      expect(waitedFor(['p1'])).toBe(true)
    } finally {
      unwatch()
    }
  })

  it('KAN-15084: one name in common is the same printer and the same clock', () => {
    vi.useFakeTimers()
    setLoadingPage(screen, true, [null, 'maple-e5ca'])
    vi.advanceTimersByTime(WAIT_SAYS_MS - 100)
    setLoadingPage(screen, true, ['P1', 'maple-e5ca'])
    vi.advanceTimersByTime(100)
    expect(waitedFor(['p1'])).toBe(true)
    expect(waitedFor(['p2', 'oak-1a2b'])).toBe(false)
    expect(onLoadingPage()).toBe(false)
  })

  it('KAN-15084: the page standing ends the clock', async () => {
    vi.useFakeTimers()
    setLoadingPage(screen, true, ['p1'])
    vi.advanceTimersByTime(WAIT_SAYS_MS)
    loadingPage.pageStands = true
    await nextTick()
    expect(loadingPage.waitedOut).toBe(false)
    expect(waitedFor(['p1'])).toBe(false)
  })
})
