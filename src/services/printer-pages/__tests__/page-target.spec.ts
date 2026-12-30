import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type VueRouter from 'vue-router'
import store from '@/store'
import type { InstanceConfig } from '@/store/config/types'
import { discoveryState } from '@/services/muon-cloud/discovery'
import { CANCEL_AFTER_MS, ASKS_FOR_MS, dismissStop, sendStop, stopState, useStopRoutes } from '@/services/control/emergency-stop'
import { forgetAddresses, noteAnotherThere, noteSeen } from '@/services/control/connection-proof'
import { noSocketOpens } from '../../../../tests/unit/nothing-answers'

// The stop's own connection has its tests in stop-own-connection.spec.ts. Here none opens.
noSocketOpens(true)

// KAN-13412: while a page shows a printer's name, a press on its stop always has a target. The entry of a waiting page can get
// its key, and with it another page address, or be forgotten: the address then named nobody, and the stop went nowhere.
const route = vi.hoisted(() => ({ params: {} as Record<string, string> }))
vi.mock('@/router', () => ({ default: { currentRoute: route } }))

const { forgetPagePicks, forgetPageTarget, installPrinterPages, nameOnPage, openPrinterAt, pageForPrinter, pageTarget, printerOnPage, printerPagesState, resolveSlug, slugForInstance } = await import('..')
const { stopRoutes } = await import('@/services/control/stop-ways')

const MAPLE = 'e5cae5ca'.repeat(8)
const NEWT = 'ead9ead9'.repeat(8)
const OFFICE = 'http://192.168.1.50'
const saved = (name: string, apiUrl: string, f: Partial<InstanceConfig> = {}): InstanceConfig =>
  ({ name, apiUrl, socketUrl: `${apiUrl.replace(/^http/, 'ws')}/websocket`, active: false, ...f })
const instances = (...list: InstanceConfig[]) => { store.state.config.instances = list }

let arrive: (to: unknown, from?: unknown) => void
const openers = { activateLocalPrinter: vi.fn(() => new Promise<boolean>(() => {})), activateCloudPrinter: vi.fn() }
const router = { afterEach: (f: typeof arrive) => { arrive = f }, currentRoute: route }
/** The page of `entry`, still waiting for it. */
function waitOn (entry: InstanceConfig): string {
  const slug = slugForInstance(entry)
  route.params = { printer: slug }
  openPrinterAt(slug).catch(() => {})
  expect(stopRoutes.pagePrinter()).toBeTruthy()
  return slug
}

beforeEach(() => {
  // First, for what a test before left there.
  store.state.config.apiUrl = 'http://192.168.1.9'
  instances(saved('Ash', 'http://192.168.1.9', { active: true }))
  installPrinterPages(router as unknown as VueRouter, openers as never)
  route.params = {}
  arrive({ params: {} })
  discoveryState.cloud = []
  discoveryState.found = []
})

describe('the stop of a page that waits for its printer', () => {
  it('goes to that printer once its entry has learned its key, and another page address with it', () => {
    const entry = saved('fluidd', OFFICE)
    instances(entry)
    const slug = waitOn(entry)
    expect(stopRoutes.pagePrinter()).toMatchObject({ id: null, apiUrl: OFFICE })
    instances({ ...entry, endpointId: MAPLE, mdnsHost: 'muon-maple-e5ca.local' })
    expect(pageTarget(slug)).toMatchObject({ lost: false, target: { instance: { endpointId: MAPLE } } })
    // Its saved address is asked first, as for any printer with a key.
    expect(stopRoutes.pagePrinter()).toMatchObject({ id: MAPLE, apiUrl: '' })
    // And on, where it moves next.
    instances({ ...entry, apiUrl: 'http://192.168.137.88', endpointId: MAPLE, mdnsHost: 'muon-maple-e5ca.local' })
    expect(pageTarget(slug)).toMatchObject({ lost: false, target: { instance: { endpointId: MAPLE, apiUrl: 'http://192.168.137.88' } } })
  })

  it.each([
    ['with a key', { endpointId: MAPLE }, { id: MAPLE, apiUrl: OFFICE, moved: true }],
    ['without one', {}, { id: null, apiUrl: OFFICE, moved: true }]
  ])('is still for it after the entry was forgotten, and its address is asked first, %s', (_, keys, target) => {
    const entry = saved('Maple · E5CA', OFFICE, keys)
    instances(entry)
    waitOn(entry)
    instances()
    expect(stopRoutes.pagePrinter()).toMatchObject(target)
  })

  it('never to the printer that is open, nor to another that goes by a like name', () => {
    const entry = saved('Maple · E5CA', OFFICE, { endpointId: MAPLE })
    instances(entry)
    waitOn(entry)
    // Another printer with the very same name and characters, and one that only shares the characters.
    for (const name of ['Maple · E5CA', 'Birch · E5CA']) {
      instances(saved('Ash', 'http://192.168.1.9', { active: true }), saved(name, 'http://192.168.1.51', { endpointId: NEWT }))
      expect(stopRoutes.pagePrinter()).toMatchObject({ id: MAPLE })
    }
  })

  it('without a key: an entry that held its key before is not this one with a new key', () => {
    const entry = saved('Maple', OFFICE)
    const other = saved('Maple', OFFICE, { endpointId: NEWT, mdnsHost: 'muon-newt-ead9.local' })
    instances(entry, other)
    waitOn(entry)
    instances(other)
    expect(stopRoutes.pagePrinter()).toMatchObject({ id: null, apiUrl: OFFICE })
  })

  it('damaged saved data costs it nothing', () => {
    const entry = saved('Maple · E5CA', OFFICE, { endpointId: MAPLE })
    instances(entry)
    waitOn(entry)
    store.state.config.instances = [null] as never
    expect(stopRoutes.pagePrinter()).toMatchObject({ id: MAPLE })
  })

  it('is another page’s no more once the person has left', () => {
    const entry = saved('Maple · E5CA', OFFICE, { endpointId: MAPLE })
    instances(entry)
    const slug = waitOn(entry)
    instances()
    arrive({ params: {} })
    expect(pageTarget(slug)).toEqual({ target: null, lost: false })
  })
})

// Every case of KAN-13412's table: what the page showed, what its address names by now, and who answers where it was. A stop
// goes out without asking only to the address that the page's own entry still holds, or to a silent or locked one whose last
// word was this printer's, or that the entry with its key still holds and where nobody was heard.
// A forgotten entry without an id counts as a printer saved without one: nothing heard before the press holds back its silent
// or locked address. Nothing there is ever called stopped.
describe('where the stop of a waiting page is sent', () => {
  const MOVED = 'http://192.168.1.60'
  const ELSEWHERE = 'http://192.168.1.70'
  type Answer = 'this' | 'another' | 'silent' | 'locked'
  const ANSWERS: Answer[] = ['this', 'another', 'silent', 'locked']
  const NAME = 'Maple · E5CA'
  const who: Record<string, Answer> = {}
  let stops: string[] = []

  beforeEach(() => {
    useStopRoutes(stopRoutes)
    forgetAddresses()
    stops = []
    Object.assign(who, { [MOVED]: 'this', [ELSEWHERE]: 'another' })
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const { origin, pathname } = new URL(url, 'http://nowhere.test')
      if (pathname === '/printer/emergency_stop') {
        stops.push(origin)
        return new Response('{"result":"ok"}')
      }
      if (pathname !== '/server/muon/identity' || !who[origin] || who[origin] === 'silent') throw new TypeError('Failed to fetch')
      if (who[origin] === 'locked') return new Response('{}', { status: 401 })
      const result = who[origin] === 'this' ? { endpoint_id: MAPLE, name: NAME } : { endpoint_id: NEWT, name: 'Newt · EAD9' }
      return new Response(JSON.stringify({ result }))
    }))
  })
  afterEach(() => {
    useStopRoutes(null)
    vi.unstubAllGlobals()
  })

  /** Each way once. */
  async function press (): Promise<string[]> {
    const target = stopRoutes.pagePrinter()
    expect(target).toBeTruthy()
    await Promise.all(stopRoutes.ways(target!).map(w => w.send(new AbortController().signal, { sent () {}, refused () {} } as never).catch((): null => null)))
    return [...new Set(stops)]
  }
  /** A whole press, to its end: every phase the notice went through. */
  async function noticeOfAPress (): Promise<string[]> {
    vi.useFakeTimers()
    try {
      const phases: string[] = []
      sendStop(stopRoutes.pagePrinter() ?? null)
      for (let at = 0; at < ASKS_FOR_MS + CANCEL_AFTER_MS; at += 100) {
        await vi.advanceTimersByTimeAsync(100)
        phases.push(stopState.phase)
      }
      return phases
    } finally {
      dismissStop()
      vi.useRealTimers()
    }
  }
  const another = (keys: Partial<InstanceConfig> = {}) => saved(NAME, ELSEWHERE, { savedAt: 9, ...keys })
  const cases: Array<[string, (e: InstanceConfig) => InstanceConfig[]]> = [
    ['nothing', () => []],
    ['the same entry', e => [e]],
    ['the same entry, moved', e => [{ ...e, apiUrl: MOVED, endpointId: MAPLE }]],
    ['another with a key', () => [another({ endpointId: NEWT })]],
    ['another without one', () => [another()]],
    ['two others', () => [another(), another({ endpointId: NEWT })]]
  ]
  /** Every answer but another printer's. */
  const NOT_ANOTHER: Answer[] = ['this', 'silent', 'locked']
  /** By case: the answers at the old address with which a stop goes there. */
  const goes: Record<'with' | 'without', Record<string, Answer[]>> = {
    // KAN-14048: silent or locked, the home address the entry itself still holds gets the stop where nobody was heard yet.
    // There an id saved nowhere here gets it too: at the entry's own saved address it may be this printer, set up afresh
    // (KAN-14344). Only this entry is saved at that address.
    with: { nothing: ['this'], 'the same entry': ANSWERS, 'another with a key': ['this'], 'another without one': ['this'], 'two others': ['this'] },
    // The entry still holds that address: it always gets the stop. Another entry with this very name and serial is no other
    // printer by that: a stop goes there, though never to that entry's address or by its key. Forgotten, silent or locked, the
    // old address gets it too.
    without: { nothing: NOT_ANOTHER, 'the same entry': ANSWERS, 'another with a key': NOT_ANOTHER, 'another without one': NOT_ANOTHER, 'two others': NOT_ANOTHER }
  }
  for (const key of ['with', 'without'] as const) {
    for (const [named, now] of cases) {
      it.each(ANSWERS)(`${key} a key, its address names ${named} now, and where it was there answers: %s`, async answer => {
        const entry = saved(NAME, OFFICE, { savedAt: 5, ...(key === 'with' ? { endpointId: MAPLE } : {}) })
        instances(entry)
        waitOn(entry)
        instances(...now(entry))
        who[OFFICE] = answer
        const there = named === 'the same entry, moved' ? [MOVED] : goes[key][named].includes(answer) ? [OFFICE] : []
        expect(await press()).toEqual(there)
        if (key === 'without' && !named.startsWith('the same entry') && (answer === 'silent' || answer === 'locked')) {
          const phases = await noticeOfAPress()
          expect(phases).toContain('failed')
          expect(phases).not.toContain('stopped')
        }
      })
    }

    const forgotten = key === 'with' ? 'only if it was the last to say who it is there' : 'also where another was heard there last'
    it.each(['silent', 'locked'] as const)(`${key} a key, forgotten and %s: ${forgotten}`, async answer => {
      const entry = saved(NAME, OFFICE, { savedAt: 5, ...(key === 'with' ? { endpointId: MAPLE } : { stopId: MAPLE }) })
      instances(entry)
      waitOn(entry)
      instances()
      who[OFFICE] = answer
      noteSeen(MAPLE, OFFICE)
      expect(await press()).toEqual([OFFICE])
      stops = []
      noteAnotherThere(OFFICE)
      expect(await press()).toEqual(key === 'with' ? [] : [OFFICE])
      if (key === 'without') {
        const phases = await noticeOfAPress()
        expect(phases).toContain('failed')
        expect(phases).not.toContain('stopped')
      }
    })
  }

  it('without a key, forgotten: one saved here as another printer names itself at the address during the press, and nothing is sent there', async () => {
    const entry = saved(NAME, OFFICE, { savedAt: 5 })
    instances(entry)
    waitOn(entry)
    instances(saved('Newt · EAD9', ELSEWHERE, { savedAt: 9, endpointId: NEWT }))
    who[OFFICE] = 'another'
    const phases = await noticeOfAPress()
    expect(stops).toEqual([])
    expect(phases).toContain('failed')
    expect(phases).not.toContain('stopped')
  })

  it.each([
    ['the same name', NAME, [OFFICE]],
    ['a different name', 'Birch · 11AA', []]
  ])('without a key, forgotten, and at its address is one that uses its name and is saved here under %s', async (_, name, there) => {
    const entry = saved(NAME, OFFICE, { savedAt: 5 })
    instances(entry)
    waitOn(entry)
    instances(saved(name, ELSEWHERE, { savedAt: 9, endpointId: MAPLE }))
    who[OFFICE] = 'this'
    expect(await press()).toEqual(there)
  })

  it.each([['opened there', true], ['failed to open there', false]])('an entry that moved and got its key in the middle of being opened, and then %s, is stopped where it is now', async (_, apiConnected) => {
    const entry = saved('fluidd', OFFICE, { savedAt: 5 })
    instances(entry)
    waitOn(entry)
    who[OFFICE] = 'another'
    store.commit('config/setRelocateInstance', { apiUrl: OFFICE, sameAs: '', entry: store.state.config.instances[0], changes: { apiUrl: MOVED, endpointId: MAPLE, mdnsHost: 'muon-maple-e5ca.local' } })
    expect(await press()).toEqual([MOVED])
    stops = []
    // The open writes its own name and time to the entry.
    store.commit('config/setInitInstances', { apiConfig: { ...store.state.config.instances[0] }, apiConnected })
    expect(await press()).toEqual([MOVED])
  })

  it('an entry that moved to an address saved already for the same printer is that one now', async () => {
    const entry = saved(NAME, OFFICE, { savedAt: 5 })
    instances(entry, saved('Maple', MOVED, { savedAt: 7 }))
    waitOn(entry)
    who[OFFICE] = 'another'
    store.commit('config/setRelocateInstance', { apiUrl: OFFICE, sameAs: '', entry: store.state.config.instances[0], changes: { apiUrl: MOVED, endpointId: MAPLE } })
    expect(store.state.config.instances).toHaveLength(1)
    expect(await press()).toEqual([MOVED])
  })

  it('an entry saved after this one was forgotten is not it, at the same address and by the same name either', () => {
    const entry = saved(NAME, OFFICE, { savedAt: 5 })
    instances(entry)
    waitOn(entry)
    store.commit('config/setRemoveInstance', store.state.config.instances[0])
    instances(saved(NAME, OFFICE, { savedAt: 9 }))
    expect(stopRoutes.pagePrinter()).toMatchObject({ id: null, apiUrl: OFFICE, moved: true })
    expect(stopRoutes.pagePrinter()).not.toHaveProperty('entry')
  })

  it('nor is one that came with the list read anew in its place, with its name and address', async () => {
    const entry = saved(NAME, OFFICE, { savedAt: 5 })
    instances(entry)
    waitOn(entry)
    who[OFFICE] = 'another'
    // Another tab forgot it, and saved another printer there since.
    localStorage.setItem('appInstances', JSON.stringify([saved(NAME, OFFICE, { savedAt: 9 })]))
    store.commit('config/setInitInstances', { apiConfig: { apiUrl: OFFICE, socketUrl: '' }, apiConnected: true })
    expect(store.state.config.instances).toHaveLength(1)
    expect(stopRoutes.pagePrinter()).toMatchObject({ apiUrl: OFFICE, moved: true })
    expect(await press()).toEqual([])
  })

  it('an open that writes a new time and name to the entry leaves it the page’s own', () => {
    const entry = saved(NAME, OFFICE, { savedAt: 5 })
    instances(entry)
    waitOn(entry)
    localStorage.setItem('appInstances', JSON.stringify([entry]))
    store.commit('config/setInitInstances', { apiConfig: { apiUrl: OFFICE, socketUrl: '' }, apiConnected: true })
    expect(store.state.config.instances[0].savedAt).not.toBe(5)
    expect(stopRoutes.pagePrinter()).not.toHaveProperty('moved')
  })

  it('entries saved before a time was kept: the one that moved is followed, one that was there before is never taken for it', async () => {
    const entry = saved(NAME, OFFICE)
    const other = saved(NAME, ELSEWHERE)
    instances(entry, other)
    waitOn(entry)
    who[OFFICE] = 'another'
    store.commit('config/setRelocateInstance', { apiUrl: OFFICE, sameAs: '', entry: store.state.config.instances[0], changes: { apiUrl: MOVED } })
    // Without a key it still holds its address, and always gets the stop there.
    expect(await press()).toEqual([MOVED])
    stops = []
    instances(other)
    expect(stopRoutes.pagePrinter()).toMatchObject({ apiUrl: MOVED, moved: true })
    who[MOVED] = 'another'
    expect(await press()).toEqual([])
  })

  it.each([
    ['another with a key', { endpointId: NEWT, name: 'Maple e5ca' }],
    ['another without one', { name: 'Maple e5ca' }]
  ])('the page keeps the name of its printer too, when %s has its address', (_, keys) => {
    const entry = saved('Maple · E5CA', OFFICE, { savedAt: 5, endpointId: MAPLE })
    instances(entry)
    const slug = waitOn(entry)
    instances(saved('', ELSEWHERE, { savedAt: 9, ...keys }))
    expect(resolveSlug(slug)).toMatchObject({ instance: { name: 'Maple e5ca' } })
    expect(nameOnPage(slug)).toBe('Maple · E5CA')
    // What else the page offers there, Bluetooth among it, is for that same one.
    expect(printerOnPage(slug)).toMatchObject({ instance: { endpointId: MAPLE } })
    expect(stopRoutes.pagePrinter()).toMatchObject({ id: MAPLE })
  })

  it('a new name given to it meanwhile changes nothing', () => {
    const entry = saved(NAME, OFFICE, { savedAt: 5 })
    instances(entry)
    waitOn(entry)
    store.commit('config/setUpdateInstanceName', { apiUrl: OFFICE, name: 'Bench' })
    const target = stopRoutes.pagePrinter()
    expect(target).toMatchObject({ id: null, apiUrl: OFFICE })
    expect(target).not.toHaveProperty('moved')
  })
})

describe('two keys under one name (KAN-13412)', () => {
  const NAME = 'Maple · E5CA'
  const older = saved(NAME, OFFICE, { endpointId: MAPLE })
  const now = saved(NAME, 'http://192.168.1.60', { endpointId: NEWT })
  afterEach(() => {
    forgetPageTarget(MAPLE, NEWT)
    printerPagesState.typed = null
    window.history.replaceState(null, '', '/')
  })
  /** The page as a reload at `path` makes it anew, with the older one saved. */
  async function reload (path: string) {
    window.history.replaceState(null, '', path)
    vi.resetModules()
    const again = await import('..')
    const { stopRoutes: routes } = await import('@/services/control/stop-ways')
    ;(await import('@/store')).default.state.config.instances = [older]
    return { again, routes }
  }

  it('the page is of the one the person took last, and its stop for that one', () => {
    instances(older)
    const slug = pageForPrinter({ id: NEWT, name: NAME, instance: now })
    expect(slug).toBe(slugForInstance(older))
    expect(resolveSlug(slug)).toMatchObject({ instance: { endpointId: NEWT } })
    route.params = { printer: slug }
    openPrinterAt(slug).catch(() => {})
    expect(stopRoutes.pagePrinter()).toMatchObject({ id: NEWT })
    expect(pageForPrinter({ id: MAPLE, name: NAME, instance: older })).toBe(slug)
    openPrinterAt(slug).catch(() => {})
    expect(stopRoutes.pagePrinter()).toMatchObject({ id: MAPLE })
  })

  it('is kept for this tab, so that a reload shows the same one, until it is answered or the older one answers', async () => {
    instances(older)
    const slug = pageForPrinter({ id: NEWT, name: NAME, instance: now })
    expect(JSON.parse(sessionStorage.getItem('muon.pagePicks')!)).toEqual({ [slug]: { to: NEWT, from: MAPLE } })
    // As a new page would read it.
    const { again, routes } = await reload(`/${slug}`)
    route.params = { printer: slug }
    expect(again.resolveSlug(slug)).toBeNull()
    expect(again.pageTarget(slug).target).toBeNull()
    expect(routes.pagePrinter()).toMatchObject({ id: NEWT })
    forgetPagePicks(NEWT)
    expect(sessionStorage.getItem('muon.pagePicks')).not.toBeNull()
    forgetPagePicks(MAPLE)
    expect(sessionStorage.getItem('muon.pagePicks')).toBeNull()
  })

  it('a reload keeps it for the page that was shown; gone to by the switcher afterwards, that is the older one’s again', async () => {
    instances(older)
    const slug = pageForPrinter({ id: NEWT, name: NAME, instance: now })
    const { again, routes } = await reload(`/${slug}/jobs`)
    again.installPrinterPages(router as unknown as VueRouter, openers as never)
    const go = (from: Record<string, string>, to: Record<string, string>) => {
      route.params = to
      arrive({ params: to }, { params: from })
    }
    // The router starts from nowhere. Then another page of the same printer.
    go({}, { printer: slug })
    go({ printer: slug }, { printer: slug })
    expect(routes.pagePrinter()).toMatchObject({ id: NEWT })
    expect(sessionStorage.getItem('muon.pagePicks')).not.toBeNull()
    go({ printer: slug }, {})
    expect(sessionStorage.getItem('muon.pagePicks')).toBeNull()
    go({}, { printer: slug })
    expect(again.resolveSlug(slug)).toMatchObject({ instance: { endpointId: MAPLE } })
    expect(routes.pagePrinter()).toMatchObject({ id: MAPLE })
  })

  it('a reload of any other page ends it', async () => {
    instances(older)
    const slug = pageForPrinter({ id: NEWT, name: NAME, instance: now })
    const { again } = await reload('/')
    expect(again.resolveSlug(slug)).toMatchObject({ instance: { endpointId: MAPLE } })
    expect(sessionStorage.getItem('muon.pagePicks')).toBeNull()
  })

  it('pressed on the older one’s waiting page: from the press on, the page and its stop are for the one that was pressed', () => {
    instances(older)
    const slug = waitOn(older)
    expect(stopRoutes.pagePrinter()).toMatchObject({ id: MAPLE })
    discoveryState.cloud = [{ printerId: NEWT, name: NAME, model: 'M1', linked: false, localAddrs: ['192.168.1.60'], secureName: null }] as never
    expect(pageForPrinter({ id: NEWT, name: NAME, instance: null })).toBe(slug)
    expect(stopRoutes.pagePrinter()).toMatchObject({ id: NEWT })
    expect(nameOnPage(slug)).toBe(NAME)
    openers.activateLocalPrinter.mockClear()
    pageForPrinter({ id: MAPLE, name: NAME, instance: older })
    openPrinterAt(slug).catch(() => {})
    expect(openers.activateLocalPrinter).toHaveBeenCalledOnce()
    expect(stopRoutes.pagePrinter()).toMatchObject({ id: MAPLE })
  })

  it('without it, a stop on the older one’s page says that another printer is there', () => {
    instances(older)
    waitOn(older)
    expect(stopRoutes.pagePrinter()).not.toHaveProperty('otherHere')
    discoveryState.cloud = [{ printerId: NEWT, name: NAME, model: 'M1', linked: false, localAddrs: ['192.168.1.60'], secureName: null }] as never
    expect(stopRoutes.pagePrinter()).toMatchObject({ id: MAPLE, otherHere: true })
  })

  it('of two that are saved, too; and once that one is forgotten the address names nobody else', () => {
    instances(older, now)
    const slug = pageForPrinter({ id: NEWT, name: NAME, instance: now })
    expect(resolveSlug(slug)).toMatchObject({ instance: { endpointId: NEWT } })
    instances(older)
    expect(resolveSlug(slug)).toBeNull()
  })
})
