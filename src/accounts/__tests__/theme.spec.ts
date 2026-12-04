import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import { applyTheme, readTheme } from '@/accounts/theme'

type MediaQueryListenerMock = Mock<[type: string, listener: (event: MediaQueryListEvent) => void], void>

interface MockMediaQueryList {
  matches: boolean
  media: string
  addEventListener: MediaQueryListenerMock
  removeEventListener: MediaQueryListenerMock
  dispatch: (matches: boolean) => void
}

function createMockMatchMedia (initialMatches: boolean): MockMediaQueryList {
  const listeners = new Set<(event: MediaQueryListEvent) => void>()
  const mql: MockMediaQueryList = {
    matches: initialMatches,
    media: '(prefers-color-scheme: dark)',
    addEventListener: vi.fn((type: string, listener: (event: MediaQueryListEvent) => void) => {
      if (type === 'change') listeners.add(listener)
    }),
    removeEventListener: vi.fn((type: string, listener: (event: MediaQueryListEvent) => void) => {
      if (type === 'change') listeners.delete(listener)
    }),
    dispatch (matches: boolean) {
      mql.matches = matches
      for (const listener of listeners) {
        listener({ matches } as MediaQueryListEvent)
      }
    }
  }
  return mql
}

describe('accounts theme', () => {
  beforeEach(() => {
    document.documentElement.removeAttribute('data-theme')
    document.documentElement.removeAttribute('data-m3d-style')
    document.documentElement.style.removeProperty('--v-primary-base')
    document.body.className = 'v-application theme--dark'
    localStorage.clear()
  })

  afterEach(() => {
    applyTheme('dark')
    vi.restoreAllMocks()
  })

  it('applyTheme light sets theme--light and --v-primary-base #2E8580', () => {
    applyTheme('light')

    expect(document.body.classList.contains('v-application')).toBe(true)
    expect(document.body.classList.contains('theme--light')).toBe(true)
    expect(document.body.classList.contains('theme--dark')).toBe(false)
    expect(document.documentElement.dataset.theme).toBe('light')
    expect(document.documentElement.dataset.m3dStyle).toBe('glass')
    expect(document.documentElement.style.getPropertyValue('--v-primary-base').trim()).toBe('#2E8580')
  })

  it('applyTheme dark sets theme--dark and #80D6D1', () => {
    applyTheme('light')
    applyTheme('dark')

    expect(document.body.classList.contains('v-application')).toBe(true)
    expect(document.body.classList.contains('theme--dark')).toBe(true)
    expect(document.body.classList.contains('theme--light')).toBe(false)
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(document.documentElement.dataset.m3dStyle).toBe('glass')
    expect(document.documentElement.style.getPropertyValue('--v-primary-base').trim()).toBe('#80D6D1')
  })

  it('auto follows matchMedia and reacts to changes', () => {
    const mql = createMockMatchMedia(false)
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: vi.fn().mockReturnValue(mql)
    })

    applyTheme('auto')

    expect(document.body.classList.contains('v-application')).toBe(true)
    expect(document.body.classList.contains('theme--light')).toBe(true)
    expect(document.body.classList.contains('theme--dark')).toBe(false)
    expect(document.documentElement.dataset.theme).toBe('light')
    expect(document.documentElement.style.getPropertyValue('--v-primary-base').trim()).toBe('#2E8580')

    mql.dispatch(true)

    expect(document.body.classList.contains('v-application')).toBe(true)
    expect(document.body.classList.contains('theme--dark')).toBe(true)
    expect(document.body.classList.contains('theme--light')).toBe(false)
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(document.documentElement.style.getPropertyValue('--v-primary-base').trim()).toBe('#80D6D1')

    applyTheme('light')
    expect(mql.removeEventListener).toHaveBeenCalled()
  })

  it('readTheme falls back to dark when localStorage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage blocked')
    })

    expect(readTheme()).toBe('dark')
  })
})
