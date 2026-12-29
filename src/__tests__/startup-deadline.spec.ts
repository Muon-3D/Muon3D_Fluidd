import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import startup from '../../vite.config.startup'
import { leavePageAfterStops } from '@/services/control/leave-page'
import { running } from '@/services/control/stop-running'
import { dismissStop, sendStop, stopState, useStopRoutes } from '@/services/control/emergency-stop'

const limit = 120_000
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
function load (options: { href?: string, blocked?: boolean, slowWorker?: boolean } = {}) {
  const doc = document.implementation.createHTMLDocument()
  doc.body.innerHTML = '<div id="muon-loader"></div><div id="app"></div>'
  const loader = doc.getElementById('muon-loader')!
  const location = { href: options.href ?? window.location.href, reload: vi.fn() }
  const history = { replaceState: (_: unknown, title: string, url: string) => { location.href = new URL(url, location.href).href } }
  const page = Object.assign(new EventTarget(), {
    location, history, sessionStorage: options.blocked ? undefined : sessionStorage
  }) as unknown as Window
  const worker = options.slowWorker ? { getRegistrations: () => new Promise(() => {}) } : undefined
  const html = (startup() as any).transformIndexHtml.handler('<head><link rel="stylesheet" crossorigin href="/style.css"></head><body></body>', {}) as string
  const script = html.match(/<script>([\s\S]*)<\/script>/)![1].replace('import(ENTRY)', 'entry')
  let entry!: () => void
  const download = new Promise<void>(resolve => { entry = resolve })
  const navigator = {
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
  const css = (event = 'load') => doc.querySelector('link')!.dispatchEvent(new Event(event))
  const failed = () => loader.classList.contains('muon-loader--failed')
  return { page, doc, location, entry, css, main, failed }
}

it.each(['entry', 'main', 'stylesheet'])('recovers once from a held %s and ignores late success', async held => {
  const p = load()
  await tick(300)
  if (held !== 'entry') p.entry()
  if (held !== 'stylesheet') p.css()
  await tick(limit - 301)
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

it('never boots without required CSS on error', async () => {
  const p = load()
  p.entry()
  await tick(300)
  p.css('error')
  await tick(0)
  expect(p.main).not.toHaveBeenCalled()
  expect(p.location.reload).toHaveBeenCalledOnce()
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
  const second = load({ href: first.location.href })
  await tick(limit)
  expect(second.failed()).toBe(true)
  expect(second.location.reload).not.toHaveBeenCalled()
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
