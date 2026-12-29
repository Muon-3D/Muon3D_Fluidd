import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'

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
  beforeEach(async () => {
    document.documentElement.removeAttribute('data-theme')
    document.documentElement.removeAttribute('data-m3d-style')
    document.documentElement.style.removeProperty('--v-primary-base')
    document.body.className = 'v-application theme--dark'
    localStorage.clear()
    localStorage.setItem('muon3d.theme', 'dark')
    vi.resetModules()
    // Execute the same script as the page, without a server.
    await vi.importActual('../../../public/img/muon/v1/muon3d.theme.js')
    await vi.importActual('../../../public/accounts/theme-boot.js')
  })

  afterEach(() => {
    window.muonTheme?.set('dark')
    delete window.muonTheme
    vi.restoreAllMocks()
  })

  it('applyTheme light sets theme--light and --v-primary-base #2E8580', () => {
    window.muonTheme!.set('light')

    expect(document.body.classList.contains('v-application')).toBe(true)
    expect(document.body.classList.contains('theme--light')).toBe(true)
    expect(document.body.classList.contains('theme--dark')).toBe(false)
    expect(document.documentElement.dataset.theme).toBe('light')
    expect(document.documentElement.dataset.m3dStyle).toBe('glass')
    expect(document.documentElement.style.getPropertyValue('--v-primary-base').trim()).toBe('#2E8580')
  })

  it('applyTheme dark sets theme--dark and #80D6D1', () => {
    window.muonTheme!.set('light')
    window.muonTheme!.set('dark')

    expect(document.body.classList.contains('v-application')).toBe(true)
    expect(document.body.classList.contains('theme--dark')).toBe(true)
    expect(document.body.classList.contains('theme--light')).toBe(false)
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(document.documentElement.dataset.m3dStyle).toBe('glass')
    expect(document.documentElement.style.getPropertyValue('--v-primary-base').trim()).toBe('#80D6D1')
  })

  it('refreshes the Vuetify classes when another site changes mode', () => {
    localStorage.setItem('muon3d.theme', 'light')
    window.dispatchEvent(new Event('pageshow'))
    expect(window.muonTheme!.mode).toBe('light')
    expect(document.body.classList.contains('theme--light')).toBe(true)
  })

  it('auto follows matchMedia and reacts to changes', () => {
    const mql = createMockMatchMedia(false)
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: vi.fn().mockReturnValue(mql)
    })

    window.muonTheme!.set('auto')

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

    window.muonTheme!.set('light')
    expect(mql.removeEventListener).toHaveBeenCalled()
  })

  it('keeps the dark boot fallback when storage throws or the shared script is unavailable', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage blocked')
    })

    delete window.muonTheme
    vi.resetModules()
    await vi.importActual('../../../public/img/muon/v1/muon3d.theme.js')
    expect(window.muonTheme!.mode).toBe('dark')
    delete window.muonTheme
    document.body.className = 'theme--light'
    await vi.importActual('../../../public/accounts/theme-boot.js')
    expect(document.body.classList.contains('theme--dark')).toBe(true)
    expect(document.body.classList.contains('theme--light')).toBe(false)
  })
})

it('the accounts body follows the first resolved colour before the app runs, without choosing a mode', async () => {
  vi.resetModules()
  const root = document.documentElement
  root.dataset.theme = 'light'
  document.body.className = 'v-application theme--dark'
  const storage = vi.spyOn(Storage.prototype, 'getItem')
  const set = vi.fn()
  const subscribe = vi.fn(() => () => {})
  window.muonTheme = { resolved: 'light', mode: 'auto', chosen: true, set, subscribe }
  try {
    await vi.importActual('../../../public/accounts/theme-boot.js')
    expect(document.body.classList.contains('theme--light')).toBe(true)
    expect(document.body.classList.contains('theme--dark')).toBe(false)
    expect(root.style.getPropertyValue('--v-primary-base')).toBe('#2E8580')
    expect(subscribe).toHaveBeenCalledOnce()
    expect(storage).not.toHaveBeenCalled()
    expect(set).not.toHaveBeenCalled()
  } finally {
    delete window.muonTheme
    storage.mockRestore()
  }
})
