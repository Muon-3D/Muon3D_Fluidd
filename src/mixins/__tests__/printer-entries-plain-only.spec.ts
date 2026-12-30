/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 *
 * KAN-12442: a click, on the https page, on a saved printer that has no secure name. KAN-9478 moved a stale saved
 * address to the nearby secure name; this printer has none, and nothing was ever asked of it.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import PrinterEntriesMixin from '../printer-entries'
import { connectInPlace } from '@/services/muon-cloud/connect-in-place'
import { connectByAddress } from '@/services/muon-cloud/direct-address'
import { activationState } from '@/services/muon-cloud/activate'
import { discoveryState } from '@/services/muon-cloud/discovery'
import { forgetPlainMemory, plainChosen, plainKey } from '@/services/muon-cloud/plain-choice'
import { printerPagesState, resolveSlug } from '@/services/printer-pages'
import { oldKeyAnswers } from '@/services/muon-cloud/ask-old-key'
import { newKeys } from '@/services/muon-cloud/new-key'
import type { DirectoryEntry } from '@/services/muon-cloud/directory'

type Fn = (this: unknown, ...a: unknown[]) => unknown
const methods = (PrinterEntriesMixin as unknown as { options: { methods: Record<string, Fn> } }).options.methods

vi.mock('@/services/muon-cloud/connect-in-place', async (orig) => ({ ...(await orig<object>()), connectInPlace: vi.fn() }))
vi.mock('@/services/muon-cloud/ask-old-key', () => ({ oldKeyAnswers: vi.fn() }))
vi.mock('@/services/muon-cloud/direct-address', async (orig) => ({ ...(await orig<object>()), connectByAddress: vi.fn() }))
/** A press of the stop still running. */
const stop = vi.hoisted(() => ({ running: false }))
vi.mock('@/services/control/stop-running', async (orig) => ({ ...(await orig<object>()), stopRunning: () => stop.running }))
const inPlace = vi.mocked(connectInPlace)
const direct = vi.mocked(connectByAddress)

const FERRET = 'fe44'.repeat(16)
const LABEL = 'abcdefghijklmnopqrst.muonlan.net'
const beside = { printerId: FERRET, name: 'Ferret · 80ED', model: 'M1', linked: false, localAddrs: ['192.168.137.177'], secureName: null }
const entry = (o: Partial<DirectoryEntry> = {}, saved: object = {}) => ({
  key: 'local:ferret',
  section: 'local',
  name: 'Ferret · 80ED',
  endpointId: FERRET,
  health: 'available',
  detail: 'On this network',
  host: null,
  active: null,
  linkedTo: 'none',
  saved: [{ name: 'Ferret · 80ED', apiUrl: 'http://192.168.2.3', socketUrl: 'ws://192.168.2.3/websocket', active: false, endpointId: FERRET, ...saved }],
  ...o
}) as unknown as DirectoryEntry

function component () {
  const c: Record<string, unknown> = {
    ...methods,
    notice: null,
    routeProblem: null,
    routeProblemEntry: null,
    askMuonLocal: false,
    refusedKey: null,
    busyKey: null,
    openingRoute: null,
    holdKey: null,
    afterOpen: vi.fn(),
    connectCloud: vi.fn(async () => true),
    $store: { state: { socket: { open: false, ready: false }, config: { apiUrl: '' }, server: {} } }
  }
  return c as Record<string, any>
}

const chromeUa = 'Mozilla/5.0 (X11) Chrome/150.0.0.0 Safari/537.36'
beforeEach(() => {
  Object.defineProperty(navigator, 'userAgent', { configurable: true, get: () => chromeUa })
  forgetPlainMemory()
  printerPagesState.typed = null
  localStorage.clear()
  sessionStorage.clear()
  activationState.error = null
  activationState.mismatch = null
  discoveryState.cloud = [beside] as never
  discoveryState.cloudChecked = true
  ;(discoveryState as { cloudAt?: number }).cloudAt = Date.now()
  inPlace.mockReset().mockResolvedValue({ ok: false, why: 'unreachable' })
  direct.mockReset().mockResolvedValue({ ok: true, host: '192.168.137.177' })
})

describe('a card whose printer the person has yet to confirm (KAN-13412)', () => {
  it('keeps "Connect anyway" for the address it was saved at, never for the printer that answers there', async () => {
    const unsure = entry({ unsure: true, name: 'fluidd' }, { name: 'fluidd', endpointId: undefined })
    const c = component()
    c.routeProblemEntry = unsure
    await c.onProblemChoice('plain')
    expect(direct).toHaveBeenCalledWith(expect.objectContaining({ printerId: FERRET, key: 'host 192.168.2.3', byAddress: true }))
    expect([plainChosen(plainKey(null, '192.168.2.3')), plainChosen(plainKey(FERRET, null))]).toEqual([true, false])
  })

  it('and for one that asks about its new key: under neither key', async () => {
    const OLD_KEY = '0a1b'.repeat(16)
    const asking = entry({ section: 'found', saved: [], beside: beside as never, newKey: { from: OLD_KEY, to: FERRET } })
    const c = component()
    c.routeProblemEntry = asking
    await c.onProblemChoice('plain')
    expect([FERRET, OLD_KEY].map(key => plainChosen(plainKey(key, null)))).toEqual([false, false])
  })
})

describe('the answer about a new key (KAN-13412)', () => {
  const OLD_KEY = '0a1b'.repeat(16)
  const older = entry({ key: 'local:old', endpointId: OLD_KEY }, { endpointId: OLD_KEY })
  const card = (o: Partial<DirectoryEntry> = {}) => entry({ key: 'found:new', section: 'found', saved: [], beside: beside as never, older: [older], newKey: { from: OLD_KEY, to: FERRET }, ...o })
  function asked (now: DirectoryEntry[], e = card()) {
    const commit = vi.fn()
    const c = Object.assign(component(), { directory: { cloud: [], local: [], found: now }, $store: { commit } }) as Record<string, any>
    return { c, commit, say: (yes: boolean): Promise<void> => c.answerNewKey(e, yes) }
  }
  beforeEach(() => {
    newKeys.answers = []
    newKeys.heard = []
    vi.mocked(oldKeyAnswers).mockReset().mockResolvedValue(false)
  })

  it('Yes gives the older entry the new key at the address the printer has, and nothing before the old key was asked', async () => {
    const { commit, say } = asked([card()])
    let silent: (answers: boolean) => void = () => {}
    vi.mocked(oldKeyAnswers).mockReturnValueOnce(new Promise(resolve => { silent = resolve }))
    const said = say(true)
    await Promise.resolve()
    expect(oldKeyAnswers).toHaveBeenCalledWith(older)
    expect(commit).not.toHaveBeenCalled()
    silent(false)
    await said
    expect(commit.mock.calls).toEqual([
      ['config/setNewKey', { from: older.saved[0], instance: expect.objectContaining({ endpointId: FERRET, apiUrl: 'http://192.168.137.177', mdnsHost: 'muon-ferret-80ed.local' }) }],
      ['config/setForgetKey', { from: OLD_KEY, to: FERRET }]
    ])
    expect(newKeys.answers).toEqual([])
  })

  it('Yes joins nothing where the old key answers, and says that they are two', async () => {
    const { c, commit, say } = asked([card()])
    vi.mocked(oldKeyAnswers).mockResolvedValueOnce(true)
    await say(true)
    expect(commit).not.toHaveBeenCalled()
    expect(newKeys.answers).toEqual([])
    expect(newKeys.heard).toEqual([OLD_KEY])
    expect(c.notice).toBe('Your saved Ferret · 80ED just answered. These are two printers.')
  })

  it('nor where the question was settled while the old key was asked', async () => {
    const { c, commit, say } = asked([card()])
    vi.mocked(oldKeyAnswers).mockImplementationOnce(async () => {
      c.directory = { cloud: [], local: [], found: [entry({ key: 'found:new', saved: [] })] }
      return false
    })
    await say(true)
    expect(commit).not.toHaveBeenCalled()
  })

  it('Yes for an entry that only the account holds saves the printer here and leaves the account alone', async () => {
    const held = { ...older, saved: [], cloud: { id: OLD_KEY } } as unknown as DirectoryEntry
    const { commit, say } = asked([card({ older: [held] })])
    await say(true)
    expect(commit.mock.calls).toEqual([['config/setSaveInstance', expect.objectContaining({ endpointId: FERRET })], ['config/setForgetKey', { from: OLD_KEY, to: FERRET }]])
    expect(newKeys.answers).toEqual([{ from: OLD_KEY, to: FERRET, same: true }])
  })

  it('Yes takes nothing of the old key away while a stop is going out, which may be to that very key (KAN-13413)', async () => {
    vi.useFakeTimers()
    try {
      const { commit, say } = asked([card()])
      stop.running = true
      const said = say(true)
      await vi.advanceTimersByTimeAsync(3000)
      expect(oldKeyAnswers).toHaveBeenCalledOnce()
      expect(commit).not.toHaveBeenCalled()
      stop.running = false
      await vi.advanceTimersByTimeAsync(1000)
      await said
      // Asked again after that: what is written goes by an answer of now.
      expect(oldKeyAnswers).toHaveBeenCalledTimes(2)
      expect(commit).toHaveBeenCalledTimes(2)
    } finally {
      stop.running = false
      vi.useRealTimers()
    }
  })

  it('nor anything at all where the old key answers once that stop is over: they are two', async () => {
    vi.useFakeTimers()
    try {
      const { c, commit, say } = asked([card()])
      vi.mocked(oldKeyAnswers).mockResolvedValueOnce(false).mockResolvedValueOnce(true)
      stop.running = true
      const said = say(true)
      await vi.advanceTimersByTimeAsync(1000)
      stop.running = false
      await vi.advanceTimersByTimeAsync(1000)
      await said
      expect(commit).not.toHaveBeenCalled()
      expect(newKeys.heard).toEqual([OLD_KEY])
      expect(c.notice).toBe('Your saved Ferret · 80ED just answered. These are two printers.')
    } finally {
      stop.running = false
      vi.useRealTimers()
    }
  })

  it('No is only remembered, and asks nobody', async () => {
    const { commit, say } = asked([card()])
    await say(false)
    expect(commit).not.toHaveBeenCalled()
    expect(oldKeyAnswers).not.toHaveBeenCalled()
    expect(newKeys.answers).toEqual([{ from: OLD_KEY, to: FERRET, same: false }])
  })

  it('does nothing once the old key has answered since the card was drawn', async () => {
    const { commit, say } = asked([entry({ key: 'found:new', saved: [] })])
    await say(true)
    await say(false)
    expect(commit).not.toHaveBeenCalled()
    expect(newKeys.answers).toEqual([])
  })
})

describe('a click on the card', () => {
  it('asks its .local name, where the service lists it, and the saved address, held to its EndpointId, and opens it', async () => {
    const c = component()
    await c.openLocalEntry(entry())
    expect(inPlace).not.toHaveBeenCalled()
    expect(direct).toHaveBeenCalledWith(expect.objectContaining({ printerId: FERRET, addrs: ['muon-ferret-80ed.local', '192.168.137.177', '192.168.2.3'] }))
    expect(c.afterOpen).toHaveBeenCalledOnce()
    expect(c.routeProblem).toBeNull()
    expect(c.askMuonLocal).toBe(false)
  })

  it('does so when the service does not list it at all', async () => {
    discoveryState.cloud = []
    await component().openLocalEntry(entry())
    expect(direct.mock.calls[0][0].addrs).toEqual(['muon-ferret-80ed.local', '192.168.2.3'])
  })

  it('found nowhere: says where it looked and offers another try and the linking, not the shared muon3d.local question', async () => {
    direct.mockResolvedValue({ ok: false, why: 'unreachable', tried: ['muon-ferret-80ed.local', '192.168.2.3'] })
    const c = component()
    await c.openLocalEntry(entry())
    expect(c.routeProblem.line).toBe("Couldn't find Ferret · 80ED on this network. Tried muon-ferret-80ed.local and 192.168.2.3.")
    expect(c.routeProblem.detail).toContain('add it again')
    expect(c.routeProblem.choices.map((x: { id: string }) => x.id)).toEqual(expect.arrayContaining(['retry', 'link']))
    expect(c.askMuonLocal).toBe(false)
  })

  it.each([
    ['blocked', /set to keep control\.muon3d\.com away from devices on your network/],
    ['asking', /needs your permission/],
    ['unsupported', /This browser can't reach/]
  ] as const)('%s by the browser: says that, and offers another try', async (why, line) => {
    direct.mockResolvedValue({ ok: false, why })
    const c = component()
    await c.openLocalEntry(entry())
    expect(c.routeProblem.line).toMatch(line)
    expect(c.routeProblem.choices.map((x: { id: string }) => x.id)).toContain('retry')
    expect(c.routeProblem.detail).not.toContain('http')
  })

  it('another printer has its old address: that is what is said', async () => {
    direct.mockImplementation(async () => {
      activationState.error = 'This address now reaches a different printer.'
      activationState.mismatch = { wanted: FERRET, foundId: 'x', foundName: 'Cutter', host: '192.168.2.3' }
      return { ok: false, why: 'mismatch', tried: ['192.168.2.3'] }
    })
    const c = component()
    await c.openLocalEntry(entry())
    expect(c.routeProblem.line).toBe('This address now reaches a different printer.')
    expect(c.routeProblem.detail).toContain('add it again')
    expect(c.routeProblem.choices.map((x: { id: string }) => x.id)).toContain('retry')
    expect(c.askMuonLocal).toBe(false)
  })
})

describe('a saved printer with a secure name (KAN-9478 unchanged)', () => {
  it('the nearby secure name still comes first, and nothing is asked over http when it answers', async () => {
    discoveryState.cloud = [{ ...beside, secureName: LABEL }] as never
    inPlace.mockResolvedValue({ ok: true })
    await component().openLocalEntry(entry())
    expect(inPlace).toHaveBeenCalledWith(expect.objectContaining({ name: LABEL }))
    expect(direct).not.toHaveBeenCalled()
  })

  it('saved at a name with an old address in it and not listed: its stable name, then its plain ways', async () => {
    discoveryState.cloud = []
    const e = entry({}, { apiUrl: `https://192-168-2-3.${LABEL}`, mdnsHost: 'muon-ferret-80ed.local' })
    await component().openLocalEntry(e)
    expect(inPlace).toHaveBeenCalledWith(expect.objectContaining({ name: LABEL }))
    expect(direct.mock.calls[0][0].addrs).toEqual(['muon-ferret-80ed.local'])
  })
})

describe('a saved printer with a secure name that does not answer', () => {
  beforeEach(() => { discoveryState.cloud = [{ ...beside, secureName: LABEL }] as never })

  it('heard over Bluetooth: Bluetooth, and its plain address only if that fails', async () => {
    const c = component()
    c.connectOverBluetooth = vi.fn(async () => true)
    await c.openLocalEntry(entry({ nearby: { device: {} } as never }))
    expect(c.connectOverBluetooth).toHaveBeenCalledOnce()
    expect(direct).not.toHaveBeenCalled()
    c.connectOverBluetooth = vi.fn(async () => false)
    expect(await c.openLocalEntry(entry({ nearby: { device: {} } as never }))).toBe(true)
    expect(direct).toHaveBeenCalledOnce()
  })

  it('"Connect locally", picked by the person: its plain address right after the name', async () => {
    const c = component()
    expect(await c.connectLocal(entry({ nearby: { device: {} } as never }))).toBe(true)
    expect(direct).toHaveBeenCalledOnce()
  })
})

describe('a printer of the account, linked or shared', () => {
  const cloud = (online: boolean) => ({ section: 'cloud', key: 'cloud:ferret', linkedTo: 'mine', cloud: { id: FERRET, name: 'Ferret · 80ED', online, secure_name: LABEL } }) as never

  it('the secure name blocked: Muon3D carries it, and its plain address is never asked (no downgrade)', async () => {
    const c = component()
    await c.openCloudEntry(entry(cloud(true)))
    expect(c.connectCloud).toHaveBeenCalledOnce()
    expect(direct).not.toHaveBeenCalled()
  })

  it('the secure name blocked and Muon3D failing too: only then its plain address (KAN-6283)', async () => {
    const c = component()
    c.connectCloud = vi.fn(async () => false)
    expect(await c.openCloudEntry(entry(cloud(true)))).toBe(true)
    expect(c.connectCloud.mock.invocationCallOrder[0]).toBeLessThan(direct.mock.invocationCallOrder[0])
  })

  it('no internet: Muon3D has it offline, so its plain address at once', async () => {
    const c = component()
    expect(await c.openCloudEntry(entry(cloud(false)))).toBe(true)
    expect(direct).toHaveBeenCalledOnce()
    expect(c.connectCloud).not.toHaveBeenCalled()
  })

  it('a refusal over the cloud is the answer: no plain address after it', async () => {
    const c = component()
    c.connectCloud = vi.fn(async () => { c.refusedKey = 'cloud:ferret'; return false })
    await c.openCloudEntry(entry(cloud(true)))
    expect(direct).not.toHaveBeenCalled()
  })

  it('refused on its own network, where the request carries no Muon3D session: Muon3D is tried, and "no access" is not said', async () => {
    inPlace.mockRejectedValue({ status: 403 })
    direct.mockRejectedValue({ status: 403 })
    const c = component()
    await c.openCloudEntry(entry(cloud(true)))
    expect(c.connectCloud).toHaveBeenCalledOnce()
    expect(c.routeProblem).toBeNull()
  })

  it('refused on its own network with no other route: the refusal stands', async () => {
    inPlace.mockRejectedValue({ status: 403 })
    const c = component()
    await c.openCloudEntry(entry(cloud(false)))
    expect(c.routeProblem).toMatchObject({ access: { printerId: FERRET } })
  })
})

describe('no secure way in, and no "Connect anyway" pressed (KAN-13413)', () => {
  const asked = () => {
    direct.mockResolvedValue({ ok: false, why: 'unencrypted', tried: ['192.168.137.177'] })
    const c = component()
    c.$router = { push: vi.fn(async () => {}) }
    c.$route = { params: {} }
    c.$emit = vi.fn()
    return c
  }

  it('goes to the printer’s own page, where the reason, the choice and its emergency stop are; no question here', async () => {
    const c = asked()
    await c.openLocalEntry(entry())
    expect(c.$router.push).toHaveBeenCalledWith('/ferret-80ed')
    expect(c.routeProblem).toBeNull()
    expect(c.askMuonLocal).toBe(false)
    expect(c.afterOpen).not.toHaveBeenCalled()
  })

  it('an automatic move takes nobody anywhere', async () => {
    const c = asked()
    await c.connectByAddressFor(entry(), FERRET, true)
    expect(c.$router.push).not.toHaveBeenCalled()
  })

  it('where a page cannot be gone to (the print picker), the same sentence and "Connect anyway" there', async () => {
    const c = asked()
    c.leavesForPage = () => false
    await c.openLocalEntry(entry())
    expect(c.$router.push).not.toHaveBeenCalled()
    expect(c.routeProblem.line).toMatch(/^There is no secure connection to Ferret · 80ED right now, because /)
    expect(c.routeProblem.choices).toContainEqual({ id: 'plain', label: 'Connect anyway' })
    // What it means and how long it counts, as on the printer's page.
    expect(c.routeProblem.detail).toContain("Others on this network could see or change what's sent.")
    expect(c.routeProblem.detail).toContain('this tab remembers it for Ferret · 80ED at this address for up to 1 hour')
  })

  const picker = () => {
    const c = asked()
    c.leavesForPage = () => false
    return c
  }
  const anyway = { id: 'plain', label: 'Connect anyway' }

  it.each([
    ['hidden by the network', { ok: false, why: 'unreachable' }],
    ['too slow', { ok: false, why: 'slow', probe: Promise.resolve('late') }]
  ])('in the print picker, a secure name %s: the question, not another reason with its button', async (_what, answer) => {
    discoveryState.cloud = [{ ...beside, secureName: LABEL }] as never
    inPlace.mockResolvedValueOnce(answer as never).mockResolvedValue({ ok: false, why: 'late' })
    const c = picker()
    await c.openLocalEntry(entry())
    expect(c.routeProblem.line).toMatch(/^There is no secure connection to Ferret · 80ED right now, because /)
    expect(c.routeProblem.detail).toContain('In a new tab, or on another network, we ask again.')
    expect(c.routeProblem.choices).toContainEqual(anyway)
  })

  it('in the print picker, an account printer that Muon3D cannot carry: the question too', async () => {
    discoveryState.cloud = [{ ...beside, secureName: LABEL }] as never
    const c = picker()
    c.connectCloud = vi.fn(async () => false)
    await c.openCloudEntry(entry({ section: 'cloud', key: 'cloud:ferret', linkedTo: 'mine', cloud: { id: FERRET, name: 'Ferret · 80ED', online: true, secure_name: LABEL } } as never))
    expect(c.routeProblem.detail).toContain('up to 1 hour')
    expect(c.routeProblem.choices).toContainEqual(anyway)
    expect(c.askMuonLocal).toBe(false)
  })

  it('no "Connect anyway" under what stopped another route, also after the question', async () => {
    const c = picker()
    await c.openLocalEntry(entry())
    expect(c.routeProblem.choices).toContainEqual(anyway)
    c.failRoute(entry(), 'cloud', "Couldn't connect over the cloud.")
    expect(c.routeProblem.line).toBe("Couldn't connect over the cloud.")
    expect(c.routeProblem.choices).not.toContainEqual(anyway)
    direct.mockResolvedValue({ ok: false, why: 'blocked' })
    await c.openLocalEntry(entry())
    expect(c.routeProblem.choices).not.toContainEqual(anyway)
  })

  it('an address typed in goes to its page too, and is not opened from here', async () => {
    const c = asked()
    c.run = vi.fn()
    await c.openInstance({ name: '', apiUrl: 'http://192.168.2.77', socketUrl: 'ws://192.168.2.77/websocket', active: false })
    expect(c.run).not.toHaveBeenCalled()
    expect(c.$router.push).toHaveBeenCalledOnce()
    const slug = c.$router.push.mock.calls[0][0].slice(1)
    expect(resolveSlug(slug)).toMatchObject({ kind: 'local', instance: { apiUrl: 'http://192.168.2.77' } })
  })
})

describe('a saved card on Home', () => {
  function home () {
    const c = component()
    c.$router = { push: vi.fn(async () => {}) }
    c.$route = { params: {} }
    c.$emit = vi.fn()
    return c
  }

  for (const why of ['unsupported', 'unencrypted'] as const) {
    it(`KAN-14760: a saved card goes to its page when the address is ${why}`, async () => {
      direct.mockResolvedValue({ ok: false, why })
      const c = home()
      await c.openEntry(entry())
      expect(c.$router.push).toHaveBeenCalledOnce()
      expect(c.$router.push).toHaveBeenCalledWith('/ferret-80ed')
      expect(c.routeProblem).toBeNull()
      expect(c.askMuonLocal).toBe(false)
      expect(plainChosen(plainKey(FERRET, null))).toBe(false)
    })
  }

  it('KAN-14760: without local access the saved card tries Bluetooth before going to its page', async () => {
    direct.mockResolvedValue({ ok: false, why: 'unsupported' })
    const c = home()
    c.connectOverBluetooth = vi.fn(async () => false)
    await c.openEntry(entry({ nearby: {} as never }))
    expect(c.connectOverBluetooth).toHaveBeenCalledOnce()
    expect(c.$router.push).toHaveBeenCalledWith('/ferret-80ed')
    expect(c.connectOverBluetooth.mock.invocationCallOrder[0]).toBeLessThan(c.$router.push.mock.invocationCallOrder[0])
  })
})

// KAN-14760: a new printer on Wi-Fi has no Bluetooth device for the old handler to open.
it('KAN-14760: a network setup action takes only the selected identity to the finder', () => {
  const push = vi.fn(async () => {})
  methods.openFoundEntry.call({ $router: { push } }, { row: { action: 'set-up', cloudId: FERRET } })
  expect(push).toHaveBeenCalledWith({ path: '/setup/find', query: { p: FERRET } })
})

// The finder has no comparison of characters: a printer that is heard is set up through the sheet, which has one.
it('KAN-14760: a printer heard over Bluetooth opens its sheet, never the finder', () => {
  const push = vi.fn(async () => {})
  const nearby = { endpointId: FERRET }
  const page = { $router: { push }, setupDialog: false, setupPrinter: null as unknown }
  methods.openFoundEntry.call(page, { row: { action: 'set-up', cloudId: FERRET, nearby, lan: { setup: 'new', endpointId: FERRET } }, beside: { setup: 'new' } })
  expect(push).not.toHaveBeenCalled()
  expect(page).toMatchObject({ setupDialog: true, setupPrinter: nearby })
})

// KAN-14831: a card press used to wait for every local failure before reaching the printer page.
it('KAN-14831: an unconfirmed card goes straight to its keyed page without waiting or choosing plain access', () => {
  const c = component()
  c.$router = { push: vi.fn(async () => {}) }
  c.$route = { params: {} }
  c.$emit = vi.fn()
  c.connectLocal = vi.fn()
  discoveryState.cloud = [beside]
  const card = entry({ section: 'found', health: 'unconfirmed', beside, saved: [], host: beside.localAddrs[0], row: { action: 'open', cloudId: FERRET } as never })
  c.openEntry(card)
  expect(c.$router.push).toHaveBeenCalledWith('/ferret-80ed')
  expect(c.connectLocal).not.toHaveBeenCalled()
  expect(plainChosen(plainKey(FERRET, null))).toBe(false)
})
