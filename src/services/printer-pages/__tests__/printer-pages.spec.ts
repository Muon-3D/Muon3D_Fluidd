import { afterEach, describe, expect, it, vi } from 'vitest'
import { resumeAfterSetup } from '@/services/muon-setup/connection'
import { holdStopKey } from '@/services/muon-setup/stop-key'
import type VueRouter from 'vue-router'
import type { InstanceConfig } from '@/store/config/types'
import store from '@/store'
import type { ForeignPrinterRecord } from '@/services/foreign-printers/types'
import { foreignRegistry, foreignSlug } from '@/services/foreign-printers/registry'
import { httpClientActions } from '@/api/httpClientActions'
import { cloudState } from '@/services/muon-cloud/state'
import { localSession } from '@/services/muon-cloud/local-session'
import { discoveryState } from '@/services/muon-cloud/discovery'
import { MANAGED_API_URL } from '@/services/muon-cloud/origin'
import { slugForCloudPrinter } from '../slug'
import {
  activeSlug,
  installPrinterPages,
  isActiveSlug,
  isPrintersOwnPage,
  learnActiveIdentity,
  openPrinterAt,
  pageOf,
  pickTarget,
  ownPageHome,
  preferSavedPrinterFor,
  printerPageNeedsLogin,
  printerPagesState,
  rememberAlias,
  resolveSlug,
  samePageFor,
  slugForInstance,
  slugInPath,
  stepPrinter,
  type PrinterTarget
} from '..'

const instance = (apiUrl: string, extra: Partial<InstanceConfig> = {}): InstanceConfig => ({
  name: 'fluidd',
  apiUrl,
  socketUrl: apiUrl.replace(/^http/, 'ws') + '/websocket',
  active: false,
  ...extra
})

const local = (slug: string, apiUrl: string, extra: Partial<InstanceConfig> = {}): PrinterTarget =>
  ({ kind: 'local', slug, instance: instance(apiUrl, extra) })
const cloud = (slug: string, printerId: string): PrinterTarget => ({ kind: 'cloud', slug, printerId })

afterEach(() => {
  printerPagesState.learned = {}
  printerPagesState.aliases = {}
  localStorage.clear()
})

describe("a saved printer's slug", () => {
  it('comes from its .local name, once Fluidd has seen it', () => {
    expect(slugForInstance(instance('http://192.168.1.153', { mdnsHost: 'muon-boxwood-367a.local' }))).toBe('boxwood-367a')
  })

  it('comes from what the printer said about itself, before anything else', () => {
    printerPagesState.learned = { 'http://192.168.1.153': 'workshop-one-367a' }
    expect(slugForInstance(instance('http://192.168.1.153/', { mdnsHost: 'muon-boxwood-367a.local' }))).toBe('workshop-one-367a')
  })

  it('is its name and a hash of its address otherwise', () => {
    expect(slugForInstance(instance('http://192.168.1.20', { name: 'Voron' }))).toMatch(/^voron-[a-z0-9]{4}$/)
  })
})

it.each(['press', 'redirect', 'left'])('KAN-15312: only a press opens through a window, navigation by %s', async how => {
  const saved = instance('https://printer.local', { name: 'Walnut' })
  const previous = store.state
  store.replaceState({ ...previous, config: { ...previous.config, instances: [saved], apiUrl: '' } })
  const afterEach = vi.fn()
  const currentRoute = { params: { printer: '' } }
  const activateLocalPrinter = vi.fn(async () => true)
  installPrinterPages({ afterEach, currentRoute } as unknown as VueRouter, { activateLocalPrinter, activateCloudPrinter: vi.fn() })
  const close = holdStopKey({ active: true, overPage: true, stop: vi.fn() })
  try {
    const page = pageOf({ id: null, name: saved.name, instance: saved })
    if (how === 'press') page.take()
    currentRoute.params.printer = page.slug
    afterEach.mock.calls[0][0](currentRoute, { name: 'Printers', params: {} })
    expect(activateLocalPrinter).toHaveBeenCalledTimes(how === 'press' ? 1 : 0)
    if (how === 'left') currentRoute.params.printer = 'other'
    close()
    await resumeAfterSetup(() => false)
    await resumeAfterSetup(() => false)
    expect(activateLocalPrinter).toHaveBeenCalledTimes(how === 'left' ? 0 : 1)
  } finally {
    close()
    store.replaceState(previous)
  }
})

describe('opening a foreign printer', () => {
  it('does not activate local or cloud printers or change the store', async () => {
    const record: ForeignPrinterRecord = {
      id: 'foreign-test',
      kind: 'octoprint',
      name: 'Test printer',
      host: '192.168.1.250',
      via: 'direct',
      formFactor: 'bed-slinger',
      credentialsRef: null,
      addedAt: 1
    }
    foreignRegistry.records.splice(0, foreignRegistry.records.length, record)
    const openers = {
      activateLocalPrinter: vi.fn(async () => true),
      activateCloudPrinter: vi.fn(async () => {})
    }
    installPrinterPages({ afterEach: vi.fn() } as unknown as VueRouter, openers)
    const config = JSON.stringify(store.state.config)
    try {
      await expect(openPrinterAt(foreignSlug(record))).resolves.toBe(true)
      expect(openers.activateLocalPrinter).not.toHaveBeenCalled()
      expect(openers.activateCloudPrinter).not.toHaveBeenCalled()
      expect(JSON.stringify(store.state.config)).toBe(config)
    } finally {
      foreignRegistry.records.splice(0)
    }
  })
})

describe('a cloud printer route', () => {
  it('still identifies the clicked printer after the account list is renamed and reordered', () => {
    const boxwood = { id: 'same-prefix-boxwood', name: 'Boxwood' }
    const giblet = { id: 'same-prefix-giblet', name: 'Giblet' }
    const clicked = slugForCloudPrinter(boxwood)

    // The account refresh arrives between render and click. Display names and
    // ordering are presentation only; neither may change the route identity.
    const refreshed = [
      { kind: 'cloud' as const, slug: slugForCloudPrinter({ ...giblet, name: 'Boxwood' }), printerId: giblet.id },
      { kind: 'cloud' as const, slug: slugForCloudPrinter({ ...boxwood, name: 'Workshop Boxwood' }), printerId: boxwood.id }
    ]

    expect(resolveSlug(clicked, refreshed)).toMatchObject({ kind: 'cloud', printerId: boxwood.id })
  })
})

describe('the printer an address names', () => {
  const printers = [
    local('boxwood-367a', 'http://192.168.1.153'),
    cloud('boxwood-367a', 'f1f6'),
    cloud('walnut-8987', 'aa11'),
    local('voron-x1y2', 'http://192.168.1.20')
  ]

  it('is the exact one, and the saved one when this page may reach it', () => {
    expect(resolveSlug('boxwood-367a', printers)).toMatchObject({ kind: 'local', slug: 'boxwood-367a' })
    expect(resolveSlug('walnut-8987', printers)).toMatchObject({ kind: 'cloud', printerId: 'aa11' })
  })

  it('is the one with the same suffix after a rename', () => {
    expect(resolveSlug('workshop-one-367a', printers)).toMatchObject({ slug: 'boxwood-367a' })
  })

  it('is none when two different printers share the suffix, or nothing matches', () => {
    expect(resolveSlug('nothing-0000', printers)).toBeNull()
    const clash = [local('alpha-a1b2', 'http://10.0.0.1'), local('beta-a1b2', 'http://10.0.0.2')]
    expect(resolveSlug('gamma-a1b2', clash)).toBeNull()
  })
})

describe('a page opened before the printer said who it is', () => {
  it("stays the printer's page once it has, so the address is corrected rather than opened as another printer", () => {
    store.state.config.apiUrl = 'http://192.168.1.153'
    const before = activeSlug() as string
    expect(before).toMatch(/^192-168-1-153-/)
    printerPagesState.learned = { 'http://192.168.1.153': 'boxwood-367a' }
    expect(isActiveSlug(before)).toBe(false)
    rememberAlias(before, 'boxwood-367a')
    expect(activeSlug()).toBe('boxwood-367a')
    expect(isActiveSlug(before)).toBe(true)
    expect(isActiveSlug('walnut-8987')).toBe(false)
    store.state.config.apiUrl = ''
  })
})

describe("a printer's identity, answered after Fluidd moved to another printer", () => {
  const WALNUT = 'http://192.168.137.73'
  const BOXWOOD_ID = 'f1f6920f757634a16b969df342a052e2fac8af51567754717d86bf0905f1ad65'
  const walnutIdentity = { name: 'walnut', suffix: '8987', derived_name: 'walnut', endpoint_id: 'a'.repeat(64) }

  afterEach(() => {
    vi.restoreAllMocks()
    store.state.config.apiUrl = ''
    cloudState.activePrinterId = null
    cloudState.printers = []
  })

  it("is dropped, so neither printer's address becomes the other's", async () => {
    // 14 Oct: Walnut's late answer filed Boxwood's address as another name
    // for Walnut, and opening Boxwood went to Walnut's page.
    cloudState.printers = [{ id: BOXWOOD_ID, name: 'Boxwood · 367A' } as never]
    store.state.config.apiUrl = WALNUT
    let answer!: (value: unknown) => void
    vi.spyOn(httpClientActions, 'get').mockReturnValue(new Promise(resolve => { answer = resolve }) as never)
    const learning = learnActiveIdentity()

    store.state.config.apiUrl = MANAGED_API_URL
    cloudState.activePrinterId = BOXWOOD_ID
    answer({ data: { result: walnutIdentity } })

    await expect(learning).resolves.toBeNull()
    expect(printerPagesState.aliases).toEqual({})
    expect(printerPagesState.learned).toEqual({})
    expect(activeSlug()).toBe(slugForCloudPrinter({ id: BOXWOOD_ID, name: 'Boxwood · 367A' }))
    expect(isActiveSlug('walnut-8987')).toBe(false)
  })

  it('ends new when the printer identifies itself as complete', async () => {
    const { noteFoundNew, isNewPrinter } = await import('@/services/muon-setup/waiting')
    store.state.config.apiUrl = WALNUT
    noteFoundNew(WALNUT, walnutIdentity.suffix, walnutIdentity.endpoint_id)
    vi.spyOn(httpClientActions, 'get').mockResolvedValue({ data: { result: { ...walnutIdentity, setup: 'complete' } } } as never)
    await learnActiveIdentity()
    expect(isNewPrinter(WALNUT, walnutIdentity.endpoint_id)).toBe(false)
  })

  it('is kept when Fluidd is still on that printer', async () => {
    store.state.config.apiUrl = WALNUT
    vi.spyOn(httpClientActions, 'get').mockResolvedValue({ data: { result: walnutIdentity } } as never)
    await expect(learnActiveIdentity()).resolves.toBe('walnut-8987')
    expect(activeSlug()).toBe('walnut-8987')
  })
})

describe('a page that lands on the address made before the printer said who it is', () => {
  it('is corrected to the real slug as it lands, even after the identity has already come', async () => {
    store.state.config.apiUrl = 'http://192.168.9.9'
    const before = activeSlug()!
    const walnutIdentity = { name: 'walnut', suffix: '8987', derived_name: 'walnut', endpoint_id: 'a'.repeat(64) }
    vi.spyOn(httpClientActions, 'get').mockResolvedValue({ data: { result: walnutIdentity } } as never)
    await learnActiveIdentity()
    expect(before).not.toBe('walnut-8987')

    // The bare /slice redirected to the old address while the identity was in flight.
    let landed: (to: unknown) => void = () => {}
    const replace = vi.fn(() => Promise.resolve())
    const router = {
      afterEach: (hook: (to: unknown) => void) => { landed = hook },
      currentRoute: { params: { printer: before }, fullPath: `/${before}/slice`, path: `/${before}/slice` },
      replace
    } as unknown as VueRouter
    installPrinterPages(router, { activateLocalPrinter: vi.fn(async () => true), activateCloudPrinter: vi.fn(async () => {}) })
    landed({ params: { printer: before } })
    expect(replace).toHaveBeenCalledWith(expect.stringContaining('/walnut-8987/slice'))
    store.state.config.apiUrl = ''
    vi.restoreAllMocks()
  })
})

describe("another account printer's address", () => {
  it('is never kept as another name for the printer Fluidd is on', () => {
    cloudState.printers = [{ id: 'f1f6920f', name: 'Boxwood · 367A' } as never]
    store.state.config.apiUrl = 'http://192.168.137.73'
    rememberAlias(slugForCloudPrinter({ id: 'f1f6920f', name: 'Boxwood · 367A' }), 'walnut-8987')
    expect(printerPagesState.aliases).toEqual({})
    store.state.config.apiUrl = ''
    cloudState.printers = []
  })
})

describe('a printer the network search found', () => {
  const BOXWOOD_ID = 'f1f6920f757634a16b969df342a052e2fac8af51567754717d86bf0905f1ad65'
  const found = (endpointId: string | null) => ({
    host: '192.168.1.153',
    apiUrl: 'http://192.168.1.153',
    name: 'Boxwood · 367A',
    endpointId,
    mdnsHost: 'muon-boxwood-367a.local',
    link: { phase: 'linked' } as never
  })

  afterEach(() => {
    vi.restoreAllMocks()
    discoveryState.found = []
    cloudState.printers = []
    cloudState.activePrinterId = null
    store.state.config.apiUrl = ''
  })

  it('opens at its own address, through the account when it is in it', () => {
    // 2 Nov: Boxwood showed on control.muon3d.com when it was on, and
    // /boxwood-367a said "No printer called boxwood-367a here".
    cloudState.printers = [{ id: BOXWOOD_ID, name: 'Boxwood · 367A' } as never]
    discoveryState.found = [found(BOXWOOD_ID)]
    expect(resolveSlug('boxwood-367a')).toMatchObject({ kind: 'cloud', printerId: BOXWOOD_ID })
  })

  it('opens at its own address on this network when it is in no account', () => {
    discoveryState.found = [found(null)]
    expect(resolveSlug('boxwood-367a')).toMatchObject({
      kind: 'local',
      instance: { apiUrl: 'http://192.168.1.153', mdnsHost: 'muon-boxwood-367a.local' }
    })
  })

  it('does not take the address of a printer saved here', () => {
    const saved = store.state.config.instances
    store.state.config.instances = [instance('http://10.0.0.9', { mdnsHost: 'muon-boxwood-367a.local' })]
    discoveryState.found = [found(null)]
    expect(resolveSlug('boxwood-367a')).toMatchObject({ kind: 'local', instance: { apiUrl: 'http://10.0.0.9' } })
    store.state.config.instances = saved
  })

  it('is the open printer under its own address once it has said who it is over the cloud', async () => {
    cloudState.printers = [{ id: BOXWOOD_ID, name: 'Boxwood · 367A' } as never]
    store.state.config.apiUrl = MANAGED_API_URL
    cloudState.activePrinterId = BOXWOOD_ID
    vi.spyOn(httpClientActions, 'get').mockResolvedValue({
      data: { result: { name: 'Boxwood', suffix: '367a', endpoint_id: BOXWOOD_ID } }
    } as never)

    const cloudSlug = slugForCloudPrinter({ id: BOXWOOD_ID, name: 'Boxwood · 367A' })
    await expect(learnActiveIdentity()).resolves.toBe(cloudSlug)
    expect(activeSlug()).toBe(cloudSlug)
    expect(isActiveSlug('boxwood-367a')).toBe(true)
    expect(isActiveSlug('walnut-8987')).toBe(false)
  })
})

describe('the same page for another printer', () => {
  it('keeps the page, its query and its fragment', () => {
    expect(samePageFor({ params: { printer: 'boxwood-367a' }, fullPath: '/boxwood-367a/jobs?sort=name' }, 'walnut-8987'))
      .toBe('/walnut-8987/jobs?sort=name')
    expect(samePageFor({ params: { printer: 'boxwood-367a' }, fullPath: '/boxwood-367a' }, 'walnut-8987')).toBe('/walnut-8987')
    expect(samePageFor({ params: {}, fullPath: '/fleet' }, 'walnut-8987')).toBe('/walnut-8987')
  })
})

describe('the address on the first load', () => {
  it('names a printer by its first part', () => {
    expect(slugInPath('/boxwood-367a/jobs')).toBe('boxwood-367a')
    expect(slugInPath('/jobs')).toBeNull()
    expect(slugInPath('/')).toBeNull()
  })

  it('starts Fluidd on the saved printer it names', () => {
    const key = 'appInstances'
    localStorage.setItem(key, JSON.stringify([
      instance('http://192.168.1.153', { mdnsHost: 'muon-boxwood-367a.local', active: true }),
      instance('http://192.168.1.170', { mdnsHost: 'muon-walnut-8987.local' })
    ]))
    preferSavedPrinterFor('/walnut-8987/jobs', key)
    const saved: InstanceConfig[] = JSON.parse(localStorage.getItem(key)!)
    expect(saved.map(i => i.active)).toEqual([false, true])
  })

  it('marks only the printer it names when two are saved at one address (KAN-9809)', () => {
    const key = 'appInstances'
    localStorage.setItem(key, JSON.stringify([
      instance('http://192.168.137.5', { mdnsHost: 'muon-smew-9f8e.local', active: true }),
      instance('http://192.168.137.5', { mdnsHost: 'muon-newt-ead9.local' })
    ]))
    preferSavedPrinterFor('/newt-ead9/jobs', key)
    const saved: InstanceConfig[] = JSON.parse(localStorage.getItem(key)!)
    expect(saved.map(i => i.active)).toEqual([false, true])
  })

  it('leaves the saved printers alone when it names none of them', () => {
    const key = 'appInstances'
    const before = JSON.stringify([instance('http://192.168.1.153', { active: true })])
    localStorage.setItem(key, before)
    preferSavedPrinterFor('/walnut-8987', key)
    preferSavedPrinterFor('/jobs', key)
    expect(localStorage.getItem(key)).toBe(before)
  })
})

describe("a printer's own page (U2)", () => {
  it('is the page the printer Fluidd is on serves', () => {
    expect(isPrintersOwnPage('http://192.168.1.153', { origin: 'http://192.168.1.153', hostname: '192.168.1.153' })).toBe(true)
    expect(isPrintersOwnPage('http://muon-boxwood-367a.local', { origin: 'http://muon-boxwood-367a.local', hostname: 'muon-boxwood-367a.local' })).toBe(true)
  })

  it('is not the shared name, the console, or a page with no printer', () => {
    expect(isPrintersOwnPage('http://muon3d.local', { origin: 'http://muon3d.local', hostname: 'muon3d.local' })).toBe(false)
    expect(isPrintersOwnPage('http://192.168.1.153', { origin: 'https://app.muon3d.com', hostname: 'app.muon3d.com' })).toBe(false)
    expect(isPrintersOwnPage('https://muon-cloud.invalid', { origin: 'https://muon-cloud.invalid', hostname: 'muon-cloud.invalid' })).toBe(false)
    expect(isPrintersOwnPage('', { origin: 'http://x', hostname: 'x' })).toBe(false)
  })
})

describe('[ and ]', () => {
  const printers = [
    local('boxwood-367a', 'http://10.0.0.5'),
    cloud('boxwood-367a', 'p1'),
    cloud('walnut-8987', 'p2'),
    local('maple-1c04', 'http://10.0.0.7')
  ]

  it('step to the next printer and the one before, each printer once', () => {
    expect(stepPrinter('boxwood-367a', 1, printers)).toBe('walnut-8987')
    expect(stepPrinter('walnut-8987', -1, printers)).toBe('boxwood-367a')
  })

  it("follow the switcher's order: the account's printers, a linked one among them, then this browser's", () => {
    const linked = [local('maple-1c04', 'http://10.0.0.7'), local('boxwood-367a', 'http://10.0.0.5'), cloud('walnut-8987', 'p2'), cloud('boxwood-367a', 'p1')]
    expect(stepPrinter('walnut-8987', 1, linked)).toBe('boxwood-367a')
    expect(stepPrinter('boxwood-367a', 1, linked)).toBe('maple-1c04')
  })

  it('go round from the last to the first', () => {
    expect(stepPrinter('maple-1c04', 1, printers)).toBe('boxwood-367a')
    expect(stepPrinter('boxwood-367a', -1, printers)).toBe('maple-1c04')
  })

  it('do nothing with one printer', () => {
    expect(stepPrinter('boxwood-367a', 1, [local('boxwood-367a', 'http://10.0.0.5')])).toBeNull()
  })
})

describe('a printer opened by its address', () => {
  const on = (slug: string) => slug === 'walnut-8987'
  const page = { apiConnected: true, authenticated: false, routePrinter: 'walnut-8987', routeName: 'Jobs', printerIndependent: false }

  it('asks for its own login once it is on and wants one', () => {
    expect(printerPageNeedsLogin(page, on)).toBe(true)
  })

  it('asks nothing before it is on, while unreachable, or once signed in', () => {
    expect(printerPageNeedsLogin({ ...page, routePrinter: 'boxwood-367a' }, on)).toBe(false)
    expect(printerPageNeedsLogin({ ...page, apiConnected: false }, on)).toBe(false)
    expect(printerPageNeedsLogin({ ...page, authenticated: true }, on)).toBe(false)
  })

  it('leaves the login page and the pages that belong to no printer alone', () => {
    expect(printerPageNeedsLogin({ ...page, routeName: 'Login' }, on)).toBe(false)
    expect(printerPageNeedsLogin({ ...page, routePrinter: undefined, printerIndependent: true }, on)).toBe(false)
  })

  it("never asks for Moonraker's login over the cloud", () => {
    // 14 Oct: Boxwood opened through Muon3D showed the login page, whose
    // password went to /access/login, which muon-link refuses to every role.
    expect(printerPageNeedsLogin({ ...page, managed: true }, on)).toBe(false)
  })
})

describe('ownPageHome (KAN-2008)', () => {
  const own = { origin: 'http://192.168.137.81:8098', hostname: '192.168.137.81' }

  it('sends the root of a printer own page straight to that printer, before any list can draw', () => {
    expect(ownPageHome('/', 'http://192.168.137.81:8098', 'boxwood-367a', own)).toBe('/boxwood-367a')
  })

  it('leaves every other address alone', () => {
    expect(ownPageHome('/boxwood-367a', 'http://192.168.137.81:8098', 'boxwood-367a', own)).toBeNull()
    expect(ownPageHome('/library', 'http://192.168.137.81:8098', 'boxwood-367a', own)).toBeNull()
  })

  it('keeps the list for the shared name, the console and a printer that is not this page', () => {
    const shared = { origin: 'http://muon3d.local', hostname: 'muon3d.local' }
    expect(ownPageHome('/', 'http://muon3d.local', 'boxwood-367a', shared)).toBeNull()
    expect(ownPageHome('/', 'http://192.168.137.95', 'boxwood-367a', own)).toBeNull()
    expect(ownPageHome('/', MANAGED_API_URL, 'boxwood-367a', own)).toBeNull()
  })

  it('waits for the old behaviour when no printer slug is known', () => {
    expect(ownPageHome('/', 'http://192.168.137.81:8098', null, own)).toBeNull()
    expect(ownPageHome('/', '', 'boxwood-367a', own)).toBeNull()
  })
})

describe('which entry opens a shared address on an https page (KAN-5972)', () => {
  const secure = local('sloe-1a2b', 'https://sloe-1a2b.muonlan.net')

  it('opens an Open printer held here by its secure local address, not through an account that lacks it', () => {
    cloudState.printers = []
    expect(pickTarget([secure, cloud('sloe-1a2b', 'ff00')], true)).toBe(secure)
  })

  it('still opens an account printer over the cloud', () => {
    cloudState.printers = [{ id: 'ff00', name: 'Sloe' } as never]
    expect(pickTarget([secure, cloud('sloe-1a2b', 'ff00')], true)).toMatchObject({ kind: 'cloud' })
    cloudState.printers = []
  })

  it('keeps Bluetooth for a held printer whose saved address is plain http, which an https page cannot reach', () => {
    cloudState.printers = []
    expect(pickTarget([local('sloe-1a2b', 'http://10.0.0.5'), cloud('sloe-1a2b', 'ff00')], true)).toMatchObject({ kind: 'cloud' })
  })

  it('prefers the saved printer on a plain http page', () => {
    expect(pickTarget([secure, cloud('sloe-1a2b', 'ff00')], false)).toBe(secure)
  })
})

describe('an identity learned at an address two printers share (KAN-9809)', () => {
  const AT = 'http://192.168.137.5'
  const NEWT_ID = '1b2c3d4e'.repeat(8)
  const SMEW_ID = '9f8e7d6c'.repeat(8)
  const smewIdentity = { name: 'smew', suffix: '9f8e', derived_name: 'smew', endpoint_id: SMEW_ID }

  afterEach(() => {
    vi.restoreAllMocks()
    store.state.config.apiUrl = ''
    store.state.config.instances = []
    localStorage.clear()
  })

  it('goes onto the saved entry that is that printer, never over another printer\'s id', async () => {
    store.state.config.apiUrl = AT
    store.state.config.instances = [instance(AT, { name: 'Newt', endpointId: NEWT_ID }), instance(AT, { name: 'Smew' })]
    vi.spyOn(httpClientActions, 'get').mockResolvedValue({ data: { result: smewIdentity } } as never)
    await learnActiveIdentity()
    expect(store.state.config.instances.map((i: InstanceConfig) => [i.name, i.endpointId])).toEqual([['Newt', NEWT_ID], ['Smew', SMEW_ID]])
  })

  it('names the open printer by the active entry, and keeps a learned slug off the other printer saved there', () => {
    store.state.config.apiUrl = AT
    store.state.config.instances = [
      instance(AT, { name: 'Newt', endpointId: NEWT_ID, mdnsHost: 'muon-newt-ead9.local' }),
      instance(AT, { name: 'Smew', endpointId: SMEW_ID, mdnsHost: 'muon-smew-9f8e.local', active: true })
    ]
    printerPagesState.learned = { [AT]: 'smew-9f8e' }
    try {
      expect(activeSlug()).toBe('smew-9f8e')
      expect(isActiveSlug('newt-ead9')).toBe(false)
      expect(slugForInstance(store.state.config.instances[0])).toBe('newt-ead9')
      expect(slugForInstance(store.state.config.instances[1])).toBe('smew-9f8e')
    } finally {
      printerPagesState.learned = {}
    }
  })

  it('keeps a temporary printer’s slug separate from a saved printer at the same address', async () => {
    store.state.config.apiUrl = AT
    store.state.config.instances = [instance(AT, { name: 'Newt', mdnsHost: 'muon-newt-ead9.local' })]
    localSession.instance = instance(AT, { name: 'Smew', endpointId: SMEW_ID, temporary: true })
    vi.spyOn(httpClientActions, 'get').mockResolvedValue({ data: { result: smewIdentity } } as never)
    try {
      await learnActiveIdentity()
      expect(activeSlug()).toBe('smew-9f8e')
      expect(slugForInstance(store.state.config.instances[0])).toBe('newt-ead9')
      expect(store.state.config.instances[0].endpointId).toBeUndefined()
    } finally {
      localSession.instance = null
    }
  })

  it('is kept with a session opened by its address alone, first answer only, whatever is saved there (KAN-12607)', async () => {
    store.state.config.apiUrl = AT
    store.state.config.instances = [instance(AT, { name: 'Newt', endpointId: NEWT_ID, active: true })]
    localSession.instance = instance(AT, { name: '' })
    const get = vi.spyOn(httpClientActions, 'get').mockResolvedValue({ data: { result: smewIdentity } } as never)
    try {
      await learnActiveIdentity()
      expect(localSession.instance).toMatchObject({ learnedId: SMEW_ID })
      // Another printer has the address after a reconnect: the session is still with the first.
      get.mockResolvedValue({ data: { result: { name: 'newt', suffix: 'ead9', derived_name: 'newt', endpoint_id: NEWT_ID } } } as never)
      await learnActiveIdentity()
      expect(localSession.instance).toMatchObject({ learnedId: SMEW_ID })
      // A printer that was asked for by its id is that one, whatever answers.
      localSession.instance = instance(AT, { name: 'Smew', endpointId: SMEW_ID })
      await learnActiveIdentity()
      expect(localSession.instance).not.toHaveProperty('learnedId')
    } finally {
      localSession.instance = null
    }
  })

  it.each<[string, string, string | undefined]>([
    ['its name is the one saved', 'Smew', SMEW_ID],
    ['its serial is the one saved', 'Bench · 9F8E', SMEW_ID],
    ['another name was saved', 'Newt', undefined],
    ['a name that looks as if it had another serial was saved', 'Smew · 1A2B', undefined],
    ['a name that ends in four digits was saved', 'Room 1234', undefined],
    ['nothing was saved to compare', 'fluidd', undefined]
  ])('onto an entry without a key: %s (KAN-13412)', async (_, name, kept) => {
    store.state.config.apiUrl = AT
    store.state.config.instances = [instance(AT, { name, active: true })]
    vi.spyOn(httpClientActions, 'get').mockResolvedValue({ data: { result: smewIdentity } } as never)
    try {
      await learnActiveIdentity()
      expect(store.state.config.instances[0].endpointId).toBe(kept)
      if (!kept) expect(store.state.config.instances[0].mdnsHost).toBeUndefined()
      // Unsettled, it is saved for the emergency stop alone: a reload on another network must not lose that way.
      expect(store.state.config.instances[0].stopId).toBe(kept ? undefined : SMEW_ID)
      // The open printer's key is known all the same, for its stop and its ways back, and is not in what is saved.
      expect(store.getters['config/getCurrentInstance'].endpointId).toBe(SMEW_ID)
    } finally {
      localSession.instance = null
    }
  })

  it.each([
    ['whoever is met at the address now takes the place of one met there before', undefined, NEWT_ID, SMEW_ID],
    ['met here itself, it is no longer a guess', undefined, SMEW_ID, SMEW_ID],
    ['and a printer with another serial than the entry\'s own only ends it', 'muon-newt-ead9.local', NEWT_ID, undefined]
  ])('for the emergency stop alone: %s (KAN-13412)', async (_, mdnsHost, stopId, now) => {
    store.state.config.apiUrl = AT
    store.state.config.instances = [instance(AT, { name: 'Workshop', active: true, stopId, stopGuess: true, ...(mdnsHost ? { mdnsHost } : {}) })]
    vi.spyOn(httpClientActions, 'get').mockResolvedValue({ data: { result: smewIdentity } } as never)
    try {
      await learnActiveIdentity()
      expect(store.state.config.instances[0].endpointId).toBeUndefined()
      expect(store.state.config.instances[0].stopId).toBe(now)
      expect(store.state.config.instances[0].stopGuess).toBeUndefined()
    } finally {
      localSession.instance = null
    }
  })

  it('onto an entry this very open made: no question about it (KAN-13412)', async () => {
    store.state.config.apiUrl = AT
    store.commit('config/setInitInstances', { apiConfig: { apiUrl: AT, socketUrl: 'ws://192.168.137.5/websocket' } })
    vi.spyOn(httpClientActions, 'get').mockResolvedValue({ data: { result: smewIdentity } } as never)
    await learnActiveIdentity()
    expect(store.state.config.instances.map((i: InstanceConfig) => i.endpointId)).toEqual([SMEW_ID])
  })

  it('is not written onto a saved entry that already names another printer', async () => {
    store.state.config.apiUrl = AT
    store.state.config.instances = [instance(AT, { name: 'Newt', endpointId: NEWT_ID })]
    vi.spyOn(httpClientActions, 'get').mockResolvedValue({ data: { result: smewIdentity } } as never)
    await learnActiveIdentity()
    expect(store.state.config.instances[0].endpointId).toBe(NEWT_ID)
  })
})
