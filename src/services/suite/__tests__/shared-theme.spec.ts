import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { CookieJar, JSDOM } from 'jsdom'
import { describe, expect, it, vi } from 'vitest'

function firstPage (host: string, jar = new CookieJar(), saved = '', blocked = false, project = '') {
  const dom = new JSDOM('<!doctype html><head><meta name="theme-color"></head>', {
    url: host, runScripts: 'outside-only', cookieJar: jar
  })
  const w = dom.window
  const root = w.document.documentElement
  const matches = Object.assign(new w.EventTarget(), { matches: false })
  w.matchMedia = vi.fn(() => matches as unknown as MediaQueryList)
  if (saved) w.localStorage.setItem('muon3d.theme', saved)
  if (project) w.localStorage.setItem('muon3d-web-slicer', project)
  if (blocked) {
    const deny = () => { throw new Error('Blocked') }
    Object.defineProperty(w, 'localStorage', { get: deny })
    Object.defineProperty(w.document, 'cookie', { get: deny, set: deny })
  }
  // Only the parser-blocking script has run. The application has not started.
  w.eval(readFileSync(resolve('public/img/muon/v1/muon3d.theme.js'), 'utf8'))
  const icon = () => w.document.querySelector<HTMLLinkElement>('link[rel="icon"]')?.href
  return { w, root, matches, icon, theme: w.muonTheme as NonNullable<Window['muonTheme']> }
}

describe('suite boot', () => {
  it('uses the host choice on a first visit to every site, ahead of stale local settings', () => {
    const jar = new CookieJar()
    const first = firstPage('https://control.muon3d.com', jar)
    first.theme.set('dark')
    for (const site of ['accounts', 'library', 'design', 'slicer', 'admin', 'fleet', 'observe', 'control']) {
      const { root, icon } = firstPage(`https://${site}.muon3d.com/path`, jar, 'light')
      expect(root.dataset.theme).toBe('dark')
      expect(root.dataset.muonTheme).toBe('dark')
      expect(root.style.colorScheme).toBe('dark')
      expect(icon()).toBe(`https://${site}.muon3d.com/img/muon/v1/dark.svg`)
    }
    const cookies = jar.getCookiesSync('https://muon3d.com/')
    expect(cookies).toHaveLength(1)
    expect(cookies[0]).toMatchObject({ value: 'dark', path: '/', sameSite: 'lax', secure: true, hostOnly: false })
    expect(jar.getCookiesSync('http://muon3d.com/')).toEqual([])
    expect(jar.getCookiesSync('https://notmuon3d.com/')).toEqual([])
  })

  it('follows the computer when asked without changing the choice or accumulating icons', () => {
    const { w, matches, root, icon, theme } = firstPage('https://library.muon3d.com/')
    theme.set('auto')
    expect(root.dataset.theme).toBe('light')
    expect(icon()).toMatch(/light\.svg$/)
    matches.matches = true
    matches.dispatchEvent(new w.Event('change'))
    expect(root.dataset.theme).toBe('dark')
    expect(icon()).toMatch(/dark\.svg$/)
    expect(w.localStorage.getItem('muon3d.theme')).toBe('auto')
    expect(w.document.cookie).toContain('=auto')
    theme.set('light')
    matches.dispatchEvent(new w.Event('change'))
    expect(icon()).toMatch(/light\.svg$/)
    expect(w.document.querySelectorAll('link[rel="icon"]')).toHaveLength(1)
  })

  it('refreshes a restored page or returning tab and releases subscriptions', () => {
    const jar = new CookieJar()
    const a = firstPage('https://accounts.muon3d.com', jar)
    const b = firstPage('https://slicer.muon3d.com', jar)
    const changed = vi.fn()
    const unsubscribe = b.theme.subscribe(changed)
    a.theme.set('light')
    b.w.dispatchEvent(new b.w.Event('pageshow'))
    expect(b.theme.mode).toBe('light')
    expect(changed).toHaveBeenCalledWith('light', 'light')
    unsubscribe()
    changed.mockClear()
    a.theme.set('dark')
    b.w.dispatchEvent(new b.w.Event('focus'))
    expect(b.theme.mode).toBe('dark')
    expect(changed).not.toHaveBeenCalled()
  })

  it('keeps local and insecure copies private and ignores malformed values', () => {
    for (const host of ['https://notmuon3d.com', 'https://muon3d.com.invalid', 'http://control.muon3d.com', 'https://device.local']) {
      const { theme, w } = firstPage(host, undefined, 'light')
      expect(theme.mode).toBe('light')
      theme.set('dark')
      expect(w.document.cookie).toBe('')
      theme.set('light; extra=1' as 'light')
      expect(theme.mode).toBe('dark')
      expect(w.localStorage.getItem('muon3d.theme')).toBe('dark')
    }
  })

  it('migrates a previous local choice and ignores invalid cookie values', () => {
    const jar = new CookieJar()
    jar.setCookieSync('__Secure-muon3d-theme=invalid; Secure; Domain=muon3d.com; Path=/', 'https://control.muon3d.com')
    const previous = firstPage('https://control.muon3d.com', jar, 'light')
    expect(previous.theme.mode).toBe('light')
    expect(firstPage('https://design.muon3d.com', jar).root.dataset.theme).toBe('light')
  })

  it('keeps working in memory with storage and cookies blocked', () => {
    const { theme, root, w } = firstPage('https://accounts.muon3d.com/', undefined, '', true)
    theme.set('light')
    w.dispatchEvent(new w.Event('focus'))
    expect(root.dataset.theme).toBe('light')
    expect(theme.mode).toBe('light')
  })
})

it('starts in the shared dark grey when there is no previous choice', () => {
  const { root, icon, theme } = firstPage('https://accounts.muon3d.com/')
  expect(theme.chosen).toBe(false)
  expect(theme.mode).toBe('dark')
  expect(root.dataset.theme).toBe('dark')
  expect(icon()).toMatch(/dark\.svg$/)
})

it('keeps a new choice if a readable cookie or local preference is read-only', () => {
  const { theme, w } = firstPage('https://accounts.muon3d.com/', undefined, 'dark')
  const cookie = w.document.cookie
  Object.defineProperty(w.document, 'cookie', { get: () => cookie, set: () => {} })
  Object.defineProperty(w, 'localStorage', { value: { getItem: () => 'dark', setItem: () => {} } })
  theme.set('light')
  w.dispatchEvent(new w.Event('focus'))
  expect(theme.mode).toBe('light')
})

it('imports the old standalone slicer preference once and never lets a project override the suite', () => {
  const former = (value: string) => JSON.stringify({ state: { themePreference: value } })
  const url = 'https://slicer.muon3d.com/'
  const jar = new CookieJar()
  const initial = firstPage(url, jar, '', false, former('light'))
  expect(initial.root.dataset.theme).toBe('light')
  expect(initial.w.localStorage.getItem('muon3d-web-slicer')).toBe(former('light'))
  expect(firstPage(url, jar, '', false, former('dark')).theme.mode).toBe('light')
  expect(firstPage(url, undefined, '', false, former('system')).theme.mode).toBe('auto')
  expect(firstPage(url, undefined, '', false, '{').theme.chosen).toBe(false)
  expect(firstPage('https://control.muon3d.com', undefined, '', false, former('light')).theme.chosen).toBe(false)
})

it('ignores stale media notifications and project writes that follow the first paint', () => {
  const { w, theme, matches } = firstPage('https://slicer.muon3d.com')
  w.localStorage.setItem('muon3d-web-slicer', JSON.stringify({ state: { themePreference: 'light' } }))
  w.dispatchEvent(new w.Event('focus'))
  expect(theme.chosen).toBe(false)
  matches.removeEventListener = () => {}
  theme.set('auto')
  theme.set('dark')
  matches.dispatchEvent(new w.Event('change'))
  expect(theme.mode).toBe('dark')
  expect(theme.resolved).toBe('dark')
})

it('shares the explicit preference through Control’s other production address too', () => {
  const jar = new CookieJar()
  firstPage('https://app.muon3d.com/', jar).theme.set('light')
  expect(firstPage('https://accounts.muon3d.com/', jar).theme.mode).toBe('light')
  const site = firstPage('https://muon3d.com/', jar)
  expect(site.theme.mode).toBe('light')
  site.theme.set('dark')
  expect(firstPage('https://app.muon3d.com/', jar, 'light').theme.mode).toBe('dark')
})

it('keeps tab artwork beside the boot file on a printer subpath, even with a query', () => {
  const dom = new JSDOM('<!doctype html><head><script src="/slicer/img/muon/v1/muon3d.theme.js?rev=1"></script></head>', {
    url: 'https://device.local/slicer/', runScripts: 'outside-only'
  })
  const { document } = dom.window
  Object.defineProperty(document, 'currentScript', { value: document.querySelector('script') })
  dom.window.eval(readFileSync(resolve('public/img/muon/v1/muon3d.theme.js'), 'utf8'))
  expect(document.querySelector<HTMLLinkElement>('link[rel="icon"]')?.href).toBe('https://device.local/slicer/img/muon/v1/dark.svg')
})

it('tints the browser on the first visit and on every automatic or direct change', () => {
  const { w, theme, matches } = firstPage('https://accounts.muon3d.com/')
  const tint = () => {
    const all = w.document.head.querySelectorAll<HTMLMetaElement>('meta[name=theme-color]')
    expect(all).toHaveLength(1)
    return all[0]!.content
  }
  expect(tint()).toBe('#141414')
  theme.set('auto')
  expect(tint()).toBe('#f2f2f7')
  matches.matches = true
  matches.dispatchEvent(new w.Event('change'))
  expect(tint()).toBe('#141414')
  theme.set('light')
  expect(tint()).toBe('#f2f2f7')
  expect(w.matchMedia).toHaveBeenCalledTimes(1)
})

it('provides the tint even when the original page supplied no colour tag', () => {
  const dom = new JSDOM('<!doctype html><head></head>', { url: 'https://library.muon3d.com/', runScripts: 'outside-only' })
  dom.window.eval(readFileSync(resolve('public/img/muon/v1/muon3d.theme.js'), 'utf8'))
  expect(dom.window.document.querySelector('meta[name=theme-color]')?.getAttribute('content')).toBe('#141414')
})
