import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/** The pages that were fetched. */
const fetched: string[] = []
const PAGES = {
  '@/views/Printers.vue': 'Printers',
  '@/views/Overview.vue': 'Overview',
  '@/views/Jobs.vue': 'Jobs',
  '@/views/Control.vue': 'Control',
  '@/views/Console.vue': 'Console',
  '@/views/Settings.vue': 'Settings',
  '@/views/Maintenance.vue': 'Maintenance',
  '@/views/Tune.vue': 'Tune'
}
const worker = vi.hoisted(() => ({ allowed: true }))
vi.mock('@/util/service-worker-policy', () => ({ serviceWorkerAllowed: () => worker.allowed }))

const connection = (value: unknown) => Object.defineProperty(navigator, 'connection', { configurable: true, value })
const at = (hostname: string, pathname: string) => ({ hostname, pathname })
/** Long enough for the page to stand still, and for everything after it. */
const longAfter = () => vi.advanceTimersByTimeAsync(20000)

beforeEach(() => {
  vi.resetModules()
  vi.useFakeTimers()
  window.requestAnimationFrame = (cb: FrameRequestCallback) => { setTimeout(() => cb(performance.now()), 0); return 0 }
  delete (window as { requestIdleCallback?: unknown }).requestIdleCallback
  document.body.innerHTML = ''
  window.history.replaceState(null, '', '/')
  fetched.length = 0
  // Again for every test: a mock's factory runs once, and it is what counts here.
  for (const [file, name] of Object.entries(PAGES)) {
    vi.doMock(file, () => {
      fetched.push(name)
      return { default: {} }
    })
  }
  worker.allowed = true
  connection(undefined)
})
afterEach(() => { vi.useRealTimers() })

describe('the first page (KAN-13770)', () => {
  it.each([
    ['the hosted list', 'control.muon3d.com', '/', ['Printers']],
    ['a printer\'s own address, whose root may become its page', 'muon-hazel-1234.local', '/', ['Printers', 'Overview']],
    ['a printer\'s page', 'control.muon3d.com', '/hazel-1234', ['Overview']],
    ['any other page, which its route fetches', 'control.muon3d.com', '/hazel-1234/jobs', []],
    ['setup', 'muon3d.local', '/setup', []]
  ])('of %s is all that is fetched while the app starts', async (_name, host, path, expected) => {
    const { fetchFirstPage } = await import('../idle')
    fetchFirstPage(at(host, path))
    await vi.advanceTimersByTimeAsync(100)
    expect([...fetched].sort()).toEqual([...expected].sort())
  })
})

describe('the next pages', () => {
  it('wait until the page stands still, and on the hosted Control are only what a printer opens on', async () => {
    const { prefetchRoutes } = await import('../idle')
    prefetchRoutes()
    await vi.advanceTimersByTimeAsync(900)
    expect(fetched).toEqual([])
    await longAfter()
    expect(fetched.sort()).toEqual(['Overview'])
  })

  it('are all of them on the copy a printer serves, which has no worker to keep them', async () => {
    worker.allowed = false
    const { prefetchRoutes } = await import('../idle')
    prefetchRoutes()
    await longAfter()
    expect(fetched.sort()).toEqual(['Console', 'Control', 'Jobs', 'Maintenance', 'Overview', 'Settings', 'Tune'])
  })

  it.each([['data saving', { saveData: true, effectiveType: '4g' }], ['a very slow connection', { saveData: false, effectiveType: '2g' }]])('are not fetched with %s', async (_name, value) => {
    connection(value)
    const { prefetchRoutes } = await import('../idle')
    await prefetchRoutes()
    await longAfter()
    expect(fetched).toEqual([])
  })
})

describe('pointing at a link', () => {
  const link = (href: string) => {
    const a = document.createElement('a')
    a.href = href
    a.innerHTML = '<span>there</span>'
    document.body.appendChild(a)
    return a.querySelector('span')!
  }
  const point = (el: Element, type = 'pointerover') => el.dispatchEvent(new Event(type, { bubbles: true }))
  /** A router whose every address has this one component. */
  const router = (component: unknown) => ({ resolve: vi.fn(() => ({ route: { matched: [{ components: { default: component } }] } })) }) as any

  it('fetches its page once, however often it is pointed at', async () => {
    const { fetchOnPointing } = await import('../idle')
    const load = vi.fn(async () => ({}))
    const r = router(load)
    fetchOnPointing(r)
    const el = link('/hazel-1234/jobs')
    point(el)
    point(el)
    point(el, 'focusin')
    expect(r.resolve).toHaveBeenCalledWith('/hazel-1234/jobs')
    expect(load).toHaveBeenCalledOnce()
  })

  it('leaves alone what is there already, another site, and data saving', async () => {
    const { fetchOnPointing } = await import('../idle')
    const there = Object.assign(vi.fn(), { cid: 7 })
    fetchOnPointing(router(there))
    point(link('/hazel-1234'))
    expect(there).not.toHaveBeenCalled()
    const load = vi.fn(async () => ({}))
    const doc = document.implementation.createHTMLDocument()
    fetchOnPointing(router(load), doc)
    const other = doc.body.appendChild(doc.createElement('a'))
    other.href = 'https://elsewhere.example/hazel-1234'
    point(other)
    connection({ saveData: true })
    const own = doc.body.appendChild(doc.createElement('a'))
    own.href = `${window.location.origin}/hazel-1234`
    point(own)
    expect(load).not.toHaveBeenCalled()
  })
})
