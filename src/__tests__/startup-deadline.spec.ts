import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import startup from '../../vite.config.startup'
import { leavePageAfterStops } from '@/services/control/leave-page'
import { running } from '@/services/control/stop-running'
import { dismissStop, sendStop, stopState, useStopRoutes } from '@/services/control/emergency-stop'

const limit = 60_000
const body = readFileSync('index.html', 'utf8').split('<body>')[1].split('</body>')[0]
const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms)
const press = {}

beforeEach(() => {
  vi.useFakeTimers()
  sessionStorage.clear()
})

afterEach(() => {
  running.delete(press)
  dismissStop()
  useStopRoutes(null)
  sessionStorage.clear()
  vi.useRealTimers()
})

// Run the generated script, controlling the entry promise and stylesheet events separately.
function load (options: { href?: string, blocked?: boolean, slowWorker?: boolean, offline?: boolean, config?: Promise<unknown>, activated?: boolean, storage?: Storage } = {}) {
  const doc = document.implementation.createHTMLDocument()
  doc.head.innerHTML = '<link rel="modulepreload" href="/main.js">'
  doc.body.innerHTML = body
  const loader = doc.getElementById('muon-loader')!
  const location = { href: options.href ?? window.location.href, reload: vi.fn() }
  const history = { replaceState: (_: unknown, title: string, url: string) => { location.href = new URL(url, location.href).href } }
  const page = Object.assign(new EventTarget(), {
    location, history, __muonHostConfig: options.config, sessionStorage: options.blocked ? undefined : options.storage ?? sessionStorage
  }) as unknown as Window & { muonAssetRecovery: () => false | Promise<boolean> }
  const worker = options.slowWorker ? { getRegistrations: () => new Promise(() => {}) } : undefined
  const html = (startup() as any).transformIndexHtml.handler('<head><link rel="stylesheet" crossorigin href="/style.css"></head><body></body>', {}) as string
  const script = html.match(/<script>([\s\S]*)<\/script>/)![1].replace('import(ENTRY)', 'entry')
  let entry!: () => void
  const download = new Promise<void>(resolve => { entry = resolve })
  const navigator = {
    onLine: !options.offline,
    userActivation: options.activated ? { hasBeenActive: true } : undefined,
    get serviceWorker () {
      if (options.blocked) throw new Error('Storage disabled')
      return worker
    }
  }
  // eslint-disable-next-line no-new-func
  new Function('window', 'document', 'navigator', 'entry', script)(page, doc, navigator, download)
  const main = vi.fn()
  download.then(() => page.muonAppMayStart).then(() => {
    if (page.muonStartup?.pending() !== false) main()
  })
  const css = (event = 'load') => doc.querySelector('link[rel=stylesheet]')!.dispatchEvent(new Event(event))
  const failed = () => loader.classList.contains('muon-loader--failed')
  return { page, doc, location, entry, css, main, failed, navigator }
}

it.each(['entry', 'main', 'stylesheet'])('recovers once from a held %s and ignores late success', async held => {
  const p = load()
  await tick(300)
  if (held !== 'entry') p.entry()
  if (held !== 'stylesheet') p.css()
  await tick(limit - 1)
  expect(p.location.reload).not.toHaveBeenCalled()
  expect(p.main).toHaveBeenCalledTimes(held === 'main' ? 1 : 0)
  await tick(1)
  expect(p.location.reload).toHaveBeenCalledOnce()
  if (held === 'entry') p.entry()
  if (held === 'stylesheet') p.css()
  await tick(0)
  expect(p.main).toHaveBeenCalledTimes(held === 'main' ? 1 : 0)
  expect(p.page.muonStartup!.mount()).toBe(false)
  p.page.muonStartFailed!()
  await tick(limit)
  expect(p.location.reload).toHaveBeenCalledOnce()
})

it('waits for the stylesheet but still boots once on a definite error', async () => {
  const p = load()
  p.entry()
  await tick(300)
  expect(p.main).not.toHaveBeenCalled()
  p.css('error')
  p.css()
  await tick(0)
  expect(p.main).toHaveBeenCalledOnce()
  expect(p.page.muonStartup!.mount()).toBe(true)
  await tick(limit)
  expect(p.location.reload).not.toHaveBeenCalled()
})

it('keeps a sign-in return in this document after the entry clears the query', async () => {
  const p = load({ href: new URL('?state&code', window.location.href).href })
  p.location.href = window.location.href
  await tick(limit)
  expect(p.location.reload).not.toHaveBeenCalled()
  expect(p.failed()).toBe(true)
  expect(sessionStorage.getItem('muon.startupReload')).toBeNull()
  expect(p.page.muonStartup!.mount()).toBe(true)
  expect(p.failed()).toBe(false)
})

it('allows late init after the departure guard declines navigation', async () => {
  const p = load()
  const leave = vi.fn(async () => false)
  p.page.muonStartup!.leave = leave
  await tick(limit)
  expect(leave).toHaveBeenCalledOnce()
  expect(p.location.reload).not.toHaveBeenCalled()
  expect(p.failed()).toBe(true)
  expect(p.page.muonStartup!.mount()).toBe(true)
  expect(p.failed()).toBe(false)
})

it('offers retry with no storage', async () => {
  const p = load({ blocked: true })
  await tick(limit)
  expect(p.failed()).toBe(true)
  expect(p.location.reload).not.toHaveBeenCalled()
})

it('offers retry after a second loss even beyond the storage window', async () => {
  const first = load()
  first.page.muonStartFailed!()
  await tick(0)
  expect(first.location.reload).toHaveBeenCalledOnce()
  await tick(60_001)
  const second = load({ href: first.location.href })
  await tick(limit)
  expect(second.failed()).toBe(true)
  expect(second.location.reload).not.toHaveBeenCalled()
})

it.each(['second loss', 'init failure', 'press'])('rejects late router recovery after %s, even after the stamp expires', async reason => {
  const p = load({ href: reason === 'second loss' ? new URL('?_r=1', window.location.href).href : undefined })
  if (reason === 'init failure') p.page.muonStartup!.giveUp()
  if (reason === 'press') p.doc.body.dispatchEvent(new Event('pointerdown'))
  await tick(limit * 2)
  expect(p.failed()).toBe(true)
  // Vite can notify the router before the entry catches an import failure.
  const recovery = p.page.muonAssetRecovery()
  p.page.muonStartFailed!()
  await tick(limit)
  expect(p.location.reload).not.toHaveBeenCalled()
  expect(recovery).toBe(false)
  expect(p.failed()).toBe(true)
})

it('keeps the tab retry spent through clean URLs and manual attempts until handoff', async () => {
  const first = load()
  await tick(limit)
  expect(first.location.reload).toHaveBeenCalledOnce()
  const second = load({ href: first.location.href })
  expect(second.location.href).toBe(window.location.href)
  await tick(limit * 2)
  expect(second.failed()).toBe(true)
  const retry = load({ href: second.location.href })
  await tick(limit)
  expect(retry.location.reload).not.toHaveBeenCalled()
  expect(retry.failed()).toBe(true)
  expect(sessionStorage.getItem('muon.startupReload')).toBe('1')
  expect(retry.page.muonStartup!.mount()).toBe(true)
  expect(retry.page.muonStartup!.mount()).toBe(false)
  expect(sessionStorage.getItem('muon.startupReload')).toBeNull()
  const next = load()
  await tick(limit)
  expect(next.location.reload).toHaveBeenCalledOnce()
})

it('reserves recovery for the loader before handoff', async () => {
  const p = load()
  expect(p.page.muonAssetRecovery()).toBe(false)
  expect(p.page.muonStartup!.pending()).toBe(true)
  await tick(limit)
  expect(p.location.reload).toHaveBeenCalledOnce()
})

it('enables router recovery at handoff and retains its 60 s cooldown', async () => {
  const first = load()
  await tick(limit)
  const second = load({ href: first.location.href })
  expect(second.page.muonStartup!.mount()).toBe(true)
  expect(second.page.muonAssetRecovery()).toBe(false)
  await tick(limit)
  await expect(second.page.muonAssetRecovery()).resolves.toBe(true)
  expect(second.location.reload).toHaveBeenCalledOnce()
  const third = load()
  await tick(limit * 2)
  expect(third.location.reload).not.toHaveBeenCalled()
  expect(third.failed()).toBe(true)
})

it('disarms at handoff even with the loader still visible', async () => {
  const p = load()
  p.entry()
  await tick(limit - 1)
  p.css()
  await tick(0)
  expect(p.main).toHaveBeenCalledOnce()
  expect(p.page.muonStartup!.mount()).toBe(true)
  p.page.muonStartFailed!()
  await tick(limit)
  expect(p.location.reload).not.toHaveBeenCalled()
  expect(p.failed()).toBe(false)
})

it('leaves the explicit choice alone after init failure', async () => {
  const p = load()
  p.page.muonStartup!.giveUp()
  expect(p.failed()).toBe(true)
  await tick(limit)
  expect(p.location.reload).not.toHaveBeenCalled()
})

it.each(['beforeunload', 'pagehide', 'new page', 'mounted'])('rechecks %s after waiting for workers', async change => {
  const p = load({ slowWorker: true })
  await tick(limit)
  expect(sessionStorage.getItem('muon.assetReload')).toBeTruthy()
  if (change === 'new page') p.location.href += '#next'
  else if (change === 'mounted') p.doc.getElementById('app')!.remove()
  else p.page.dispatchEvent(new Event(change))
  await tick(3000)
  expect(p.location.reload).not.toHaveBeenCalled()
  expect(sessionStorage.getItem('muon.assetReload')).toBeNull()
})

it('honours a press just before timeout, then its answer, then departure', async () => {
  const p = load()
  if (p.page.muonStartup) p.page.muonStartup.leave = leavePageAfterStops
  await tick(limit - 1)
  running.add(press)
  await tick(1)
  expect(sessionStorage.getItem('muon.assetReload')).toBeTruthy()
  expect(p.location.reload).not.toHaveBeenCalled()
  stopState.phase = 'failed'
  running.delete(press)
  await tick(6000)
  expect(p.location.reload).not.toHaveBeenCalled()
  p.page.dispatchEvent(new Event('pagehide'))
  dismissStop()
  await tick(500)
  expect(p.location.reload).not.toHaveBeenCalled()
  expect(sessionStorage.getItem('muon.assetReload')).toBeNull()
})

it('waits for the real stop and its answer with the guard installed during worker update', async () => {
  const p = load({ slowWorker: true })
  let answer!: (result: 'stopped') => void
  const reply = new Promise<'stopped'>(resolve => { answer = resolve })
  const send = vi.fn(() => reply)
  useStopRoutes({
    connected: () => ({ id: null }),
    pagePrinter: () => undefined,
    whoIsAt: async () => ({ who: 'this' }),
    ways: () => [{ send }]
  })
  await tick(limit + 2999)
  if (p.page.muonStartup) p.page.muonStartup.leave = leavePageAfterStops
  sendStop({ id: 'test', name: '', apiUrl: '', store: null })
  expect(send).toHaveBeenCalledOnce()
  await tick(1)
  expect(p.location.reload).not.toHaveBeenCalled()
  answer('stopped')
  await tick(7000)
  expect(stopState.phase).toBe('stopped')
  expect(p.location.reload).not.toHaveBeenCalled()
  dismissStop()
  await tick(250)
  expect(p.location.reload).toHaveBeenCalledOnce()
})

it('counts silence from each finished preload, stylesheet and entry, even beyond two minutes', async () => {
  const p = load()
  await tick(limit - 1)
  p.doc.querySelector('link[rel=modulepreload]')!.dispatchEvent(new Event('load'))
  await tick(limit - 1)
  p.css()
  await tick(limit - 1)
  p.entry()
  await tick(limit - 1)
  expect(p.main).toHaveBeenCalledOnce()
  expect(p.location.reload).not.toHaveBeenCalled()
  await tick(1)
  expect(p.location.reload).toHaveBeenCalledOnce()
})

it('ignores unrelated activity and repeated events on a finished file', async () => {
  const p = load()
  const file = p.doc.querySelector('link[rel=modulepreload]')!
  file.dispatchEvent(new Event('load'))
  await tick(limit - 1)
  file.dispatchEvent(new Event('load'))
  p.doc.body.dispatchEvent(new Event('load'))
  await tick(1)
  expect(p.location.reload).toHaveBeenCalledOnce()
})

it('renews the full idle interval on a startup state change', async () => {
  const p = load()
  await tick(limit - 1)
  p.page.muonStartup!.progress!()
  await tick(limit - 1)
  expect(p.location.reload).not.toHaveBeenCalled()
  await tick(1)
  expect(p.location.reload).toHaveBeenCalledOnce()
})

it.each([
  ['pointerdown', '.muon-loader__fill'],
  ['mousedown', '.muon-stuck__early'],
  ['touchstart', '.muon-stuck__late'],
  ['click', '.muon-stuck a'],
  ['keydown', 'body']
])('a %s on %s leaves the choice to the reader without consuming the event', async (type, selector) => {
  const p = load()
  const target = p.doc.querySelector(selector)!
  const heard = vi.fn()
  target.addEventListener(type, heard)
  expect(target.dispatchEvent(new Event(type, { bubbles: true, cancelable: true }))).toBe(true)
  expect(heard).toHaveBeenCalledOnce()
  expect(p.page.muonStartup!.pending()).toBe(true)
  p.page.muonStartFailed!()
  await tick(3000)
  expect(p.location.reload).not.toHaveBeenCalled()
  expect(p.failed()).toBe(true)
  expect(sessionStorage.getItem('muon.assetReload')).toBeNull()
})

it('cancels an already scheduled reload when the reader presses during worker refresh', async () => {
  const p = load({ slowWorker: true })
  p.page.muonStartFailed!()
  await tick(2999)
  p.doc.querySelector('.muon-stuck')!.dispatchEvent(new Event('pointerdown'))
  await tick(1)
  expect(p.location.reload).not.toHaveBeenCalled()
  expect(p.failed()).toBe(true)
  expect(sessionStorage.getItem('muon.assetReload')).toBeNull()
})

it.each(['asset error', 'idle', 'init failure'])('says offline alongside the guidance on %s and never reloads', async reason => {
  const p = load({ offline: true })
  if (reason === 'asset error') p.page.muonStartFailed!()
  if (reason === 'init failure') p.page.muonStartup!.giveUp()
  await tick(120_000)
  expect(p.location.reload).not.toHaveBeenCalled()
  expect(p.failed()).toBe(true)
  expect(p.doc.querySelector('.muon-stuck__offline:not([hidden])')?.textContent).toMatch(/offline/i)
  expect(p.doc.querySelector('.muon-stuck__late')?.textContent).toContain('To stop a printer')
  expect(sessionStorage.getItem('muon.assetReload')).toBeNull()
})

it('rechecks connectivity at the last instant even before the offline event', async () => {
  const p = load({ slowWorker: true })
  p.page.muonStartFailed!()
  await tick(2999)
  p.navigator.onLine = false
  await tick(1)
  expect(p.location.reload).not.toHaveBeenCalled()
  expect(p.doc.querySelector('.muon-stuck__offline:not([hidden])')).toBeTruthy()
  expect(sessionStorage.getItem('muon.assetReload')).toBeNull()
})

it('shows disconnection while waiting, allows cached mount and retires the notice', () => {
  const p = load()
  p.navigator.onLine = false
  p.page.dispatchEvent(new Event('offline'))
  const status = p.doc.querySelector<HTMLElement>('.muon-stuck__offline')!
  expect(status.hidden).toBe(false)
  expect(p.page.muonStartup!.mount()).toBe(true)
  expect(status.hidden).toBe(true)
  p.page.dispatchEvent(new Event('offline'))
  expect(status.hidden).toBe(true)
})

it('counts a config reply but not its abort as progress', async () => {
  let answer!: (config: unknown) => void
  const config = new Promise(resolve => { answer = resolve })
  const p = load({ config })
  await tick(7000)
  answer({})
  await tick(limit - 1)
  expect(p.location.reload).not.toHaveBeenCalled()
  await tick(1)
  expect(p.location.reload).toHaveBeenCalledOnce()
  sessionStorage.clear()
  const q = load({ config: new Promise(resolve => setTimeout(() => resolve(null), 8000)) })
  await tick(limit)
  expect(q.location.reload).toHaveBeenCalledOnce()
})

it('clears the offline notice on reconnection without starting a reload', async () => {
  const p = load({ offline: true })
  p.page.muonStartFailed!()
  p.navigator.onLine = true
  p.page.dispatchEvent(new Event('online'))
  await tick(120_000)
  expect(p.doc.querySelector<HTMLElement>('.muon-stuck__offline')!.hidden).toBe(true)
  expect(p.failed()).toBe(true)
  expect(p.location.reload).not.toHaveBeenCalled()
})

it('honours an interaction reported before the bootstrap ran on a partially received page', async () => {
  const p = load({ activated: true })
  p.page.muonStartFailed!()
  await tick(3000)
  expect(p.location.reload).not.toHaveBeenCalled()
  expect(p.failed()).toBe(true)
  expect(sessionStorage.getItem('muon.assetReload')).toBeNull()
})

it.each(['press', 'offline', 'storage refused', 'second loss', 'reload threw'])('hands off once when main arrives at 61 s after %s', async reason => {
  if (reason === 'second loss') sessionStorage.setItem('muon.startupReload', '1')
  const p = load({ offline: reason === 'offline', blocked: reason === 'storage refused' })
  if (reason === 'press') p.doc.body.dispatchEvent(new Event('pointerdown'))
  if (reason === 'reload threw') p.location.reload.mockImplementation(() => { throw Error('denied') })
  p.entry()
  await tick(300)
  p.css()
  await tick(61_000)
  expect(p.failed()).toBe(true)
  expect(p.doc.querySelector('.muon-stuck a')).toBeTruthy()
  const startup = p.page.muonStartup!
  expect(startup.pending()).toBe(true)
  startup.progress!()
  expect(startup.mount()).toBe(true)
  expect(startup.mount()).toBe(false)
  p.page.muonStartFailed!()
  p.page.dispatchEvent(new Event('offline'))
  await tick(2 * limit)
  expect(p.failed()).toBe(false)
  expect(p.doc.querySelector('.muon-stuck')).toBeNull()
  expect(p.location.reload).toHaveBeenCalledTimes(reason === 'reload threw' ? 1 : 0)
})

it.each(['entry', 'stylesheet'])('still waits for a late %s after offering retry', async held => {
  const p = load({ activated: true })
  await tick(300)
  if (held === 'entry') p.css()
  else p.entry()
  await tick(61_000)
  expect(p.failed()).toBe(true)
  expect(p.main).not.toHaveBeenCalled()
  if (held === 'entry') p.entry()
  else p.css()
  await tick(0)
  expect(p.main).toHaveBeenCalledOnce()
  expect(p.page.muonStartup!.mount()).toBe(true)
  await tick(limit)
  expect(p.location.reload).not.toHaveBeenCalled()
})

it.each(['before', 'after'])('main resumes during worker refresh and mounts %s the worker timeout', async order => {
  const p = load({ slowWorker: true })
  await tick(limit + 1000)
  expect(sessionStorage.getItem('muon.assetReload')).toBeTruthy()
  p.page.muonStartup!.progress!()
  if (order === 'after') await tick(2000)
  expect(p.location.reload).not.toHaveBeenCalled()
  expect(p.page.muonStartup!.mount()).toBe(true)
  await tick(limit * 2)
  expect(p.failed()).toBe(false)
  expect(p.location.reload).not.toHaveBeenCalled()
  expect(sessionStorage.getItem('muon.assetReload')).toBeNull()
  expect(sessionStorage.getItem('muon.startupReload')).toBeNull()
})

it('cancels the outstanding departure when config is exhausted during recovery', async () => {
  const p = load({ slowWorker: true })
  await tick(limit + 1000)
  p.page.muonStartup!.giveUp()
  expect(p.failed()).toBe(true)
  expect(p.page.muonStartup!.mount()).toBe(false)
  await tick(limit)
  expect(p.failed()).toBe(true)
  expect(p.location.reload).not.toHaveBeenCalled()
})

it.each(['main', 'mount', 'stylesheet'])('keeps %s available during a beforeunload that stays', async step => {
  const p = load()
  const startup = p.page.muonStartup!
  p.entry()
  await tick(300)
  if (step !== 'stylesheet') p.css()
  await tick(0)
  expect(p.main).toHaveBeenCalledTimes(step === 'stylesheet' ? 0 : 1)
  if (step === 'mount') startup.progress!()
  p.page.dispatchEvent(new Event('beforeunload'))
  await tick(1000)
  if (step === 'stylesheet') {
    p.css()
    await tick(0)
    expect(p.main).toHaveBeenCalledOnce()
  }
  if (step !== 'mount') {
    // main checks pending on evaluation, after the entry starts the import.
    expect(startup.pending()).toBe(true)
    startup.progress!()
  }
  expect(startup.mount()).toBe(true)
  expect(startup.mount()).toBe(false)
  await tick(limit)
  expect(p.location.reload).not.toHaveBeenCalled()
})

it('a second beforeunload extends only the reload guard', async () => {
  const p = load()
  p.page.dispatchEvent(new Event('beforeunload'))
  await tick(1000)
  p.page.dispatchEvent(new Event('beforeunload'))
  await tick(4000)
  p.page.muonStartFailed!()
  await tick(0)
  expect(p.location.reload).not.toHaveBeenCalled()
  expect(sessionStorage.getItem('muon.assetReload')).toBeNull()
  expect(p.failed()).toBe(true)
  expect(p.page.muonStartup!.mount()).toBe(true)
})

it('blocks handoff on pagehide even before the deadline', () => {
  const p = load()
  p.page.dispatchEvent(new Event('pagehide'))
  expect(p.page.muonStartup!.mount()).toBe(false)
})

it.each(['before', 'after'])('resumes a cached page hidden %s main arrives', async order => {
  const p = load()
  const startup = p.page.muonStartup!
  p.entry()
  await tick(300)
  p.css()
  await tick(0)
  expect(p.main).toHaveBeenCalledOnce()
  if (order === 'after') startup.progress!()
  p.page.dispatchEvent(new Event('beforeunload'))
  expect(startup.pending()).toBe(true)
  p.page.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }))
  await tick(6000)
  expect(startup.pending()).toBe(false)
  expect(startup.mount()).toBe(false)
  p.page.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
  expect(startup.pending()).toBe(true)
  if (order === 'before') startup.progress!()
  expect(startup.mount()).toBe(true)
  expect(startup.mount()).toBe(false)
  await tick(limit)
  expect(p.location.reload).not.toHaveBeenCalled()
})

it('keeps late main out after an issued reload and pagehide', async () => {
  const p = load()
  p.entry()
  await tick(300)
  p.css()
  await tick(0)
  expect(p.main).toHaveBeenCalledOnce()
  await tick(limit)
  expect(p.location.reload).toHaveBeenCalledOnce()
  expect(p.page.muonStartup!.pending()).toBe(false)
  expect(p.page.muonStartup!.mount()).toBe(false)
  p.page.dispatchEvent(new Event('pagehide'))
  await tick(limit)
  expect(p.page.muonStartup!.mount()).toBe(false)
  p.page.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
  expect(p.page.muonStartup!.pending()).toBe(false)
  expect(sessionStorage.getItem('muon.startupReload')).toBe('1')
})

it('reopens a reload that never left after five seconds without another automatic attempt', async () => {
  const p = load()
  p.location.reload.mockImplementation(() => { p.page.dispatchEvent(new Event('beforeunload')) })
  await tick(limit)
  expect(p.location.reload).toHaveBeenCalledOnce()
  await tick(4999)
  expect(p.page.muonStartup!.mount()).toBe(false)
  await tick(1)
  expect(p.page.muonStartup!.pending()).toBe(true)
  expect(p.failed()).toBe(true)
  p.page.muonStartFailed!()
  await tick(2 * limit)
  expect(p.page.muonAssetRecovery()).toBe(false)
  expect(p.location.reload).toHaveBeenCalledOnce()
  expect(sessionStorage.getItem('muon.startupReload')).toBe('1')
  p.entry()
  p.css()
  await tick(0)
  expect(p.main).toHaveBeenCalledOnce()
  expect(p.page.muonStartup!.mount()).toBe(true)
  expect(p.failed()).toBe(false)
  expect(sessionStorage.getItem('muon.startupReload')).toBeNull()
  // Even after the stamp expires, the router must not issue a second reload here.
  expect(p.page.muonAssetRecovery()).toBe(false)
  await tick(limit)
  expect(p.location.reload).toHaveBeenCalledOnce()
})

it('closes handoff as soon as reload returns, before its promise settles', async () => {
  const p = load()
  const late = vi.fn()
  p.location.reload.mockImplementation(() => {
    Promise.resolve().then(() => late(p.page.muonStartup!.mount()))
  })
  await tick(limit)
  expect(late).toHaveBeenCalledWith(false)
  expect(p.location.reload).toHaveBeenCalledOnce()
})

it('keeps a second tab independent of a late handoff and a spent reload', async () => {
  const other = new Map<string, string>()
  const storage = {
    getItem: (key: string) => other.get(key) ?? null,
    setItem: (key: string, value: string) => other.set(key, value),
    removeItem: (key: string) => other.delete(key)
  } as unknown as Storage
  sessionStorage.setItem('muon.startupReload', '1')
  const first = load()
  const second = load({ storage })
  await tick(limit)
  expect(first.location.reload).not.toHaveBeenCalled()
  expect(second.location.reload).toHaveBeenCalledOnce()
  expect(first.page.muonStartup!.mount()).toBe(true)
  expect(second.page.muonStartup!.mount()).toBe(false)
  expect(other.get('muon.startupReload')).toBe('1')
  expect(sessionStorage.getItem('muon.startupReload')).toBeNull()
})
