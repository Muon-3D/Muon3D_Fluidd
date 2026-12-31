/**
 * @vitest-environment-options { "url": "https://control.e2e.test/" }
 *
 * KAN-14730: where nothing from this page can reach a printer, that is said beside its stop before a press, and from the start
 * of one. In doubt nothing changes. Only words: what is sent, and when, is the same either way.
 */
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import NoWayLine from '@/components/layout/NoWayLine.vue'
import { agreedWords } from '@/components/layout/stop-words'
import { cloudState } from '@/services/muon-cloud/state'
import { storeToken } from '@/services/muon-cloud/api'
import { discoveryState } from '@/services/muon-cloud/discovery'
import { forgetTries, noteLanTry, noteNameTry, triesOf } from '@/services/muon-cloud/secure-tries'
import { CANCEL_AFTER_MS, dismissStop, sendStop, stopState, useStopRoutes, type StopAnswer, type StopRoutes, type StopTarget, type StopWay } from '../emergency-stop'
import { forgetAddresses, noteSeen } from '../connection-proof'
import { stopRoutes } from '../stop-ways'
import { noSocketOpens } from '../../../../tests/unit/nothing-answers'

noSocketOpens(true)

const m = vi.hoisted(() => ({
  open: vi.fn(),
  held: vi.fn(),
  background: vi.fn(),
  wants: vi.fn()
}))
vi.mock('@/router', () => ({ default: { currentRoute: { params: {} } } }))
vi.mock('@/services/printer-pages', () => ({ isActiveSlug: () => false, isForeignSlug: () => false, resolveSlug: () => null, pageTarget: () => ({ target: null, lost: false }), plainHostsOnPage: (): string[] => [], unsavedFor: () => null }))
vi.mock('@/store', () => ({ default: { state: { config: { apiUrl: '', instances: [] } }, getters: { 'config/getInstances': [] } } }))
vi.mock('@/api/httpClientActions', () => ({ httpClientActions: { post: vi.fn(), defaults: { baseURL: '', headers: { common: {} } } } }))
vi.mock('@/services/muon-cloud/state', async () => {
  const { default: Vue } = await import('vue')
  return { cloudState: Vue.observable({ account: null, ready: true, activePrinterId: null, printers: [], config: {} }), heldConnection: m.held, accessForStop: vi.fn() }
})
vi.mock('@/services/muon-cloud/discovery', async () => {
  const { default: Vue } = await import('vue')
  return { discoveryState: Vue.observable({ cloud: [], found: [], cloudChecked: true, cloudFailed: false, cloudAt: 1 }), lanAddresses: (): string[] => [], refreshCloudNearby: async () => {}, lanFetch: vi.fn(), localNetworkPermission: async () => 'unknown', isOwnHotspot: () => false }
})
vi.mock('@/services/muon-cloud/endpoint-hooks', () => ({ cloudRouteOpen: m.open }))
vi.mock('@/services/muon-cloud/identity-check', () => ({ verifyLocalIdentity: async () => ({ verdict: 'unknown' }), compareIdentity: () => ({ verdict: 'unknown' }) }))
vi.mock('@/services/muon-cloud/iroh', () => ({ postOnce: vi.fn() }))
vi.mock('@/services/muon-cloud/known-addresses', () => ({ knownAddresses: (): string[] => [] }))
vi.mock('@/services/muon-ble/link', () => ({ backgroundBluetoothFor: m.background, wantsBluetoothFor: m.wants }))

const ID = 'ab'.repeat(32)
const SECURE = 'https://abcdefghijklmnopqrst.muonlan.net'
const HASH = 'abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG='
const target = (over: Partial<StopTarget> = {}): StopTarget => ({ id: ID, apiUrl: 'http://192.168.1.20', name: 'Hazel', store: null, ...over })
const row = (over: Record<string, unknown> = {}) => ({ printerId: ID, name: 'Hazel', localAddrs: ['192.168.1.20'], secureName: null, ...over })
const noWay = (t = target()) => stopRoutes.noWay!(t)
const early = (t = target()) => stopRoutes.noWay!(t, true)
const tried = async (reach: 'unreachable' | 'late') => {
  noteNameTry(ID, Promise.resolve(reach))
  await new Promise(resolve => setTimeout(resolve))
}
const listed = async (...rows: unknown[]) => {
  discoveryState.cloud = rows as never
  await new Promise(resolve => setTimeout(resolve))
}

beforeEach(() => {
  forgetTries()
  forgetAddresses()
  discoveryState.cloud = []
  discoveryState.cloudChecked = true
  discoveryState.cloudFailed = false
  discoveryState.cloudAt = 1
  cloudState.account = null
  cloudState.ready = true
  storeToken(null)
  m.open.mockReturnValue(false)
  m.held.mockReturnValue(null)
  m.background.mockReturnValue(false)
  m.wants.mockReturnValue(false)
})

describe('whether it is a fact that nothing from this page can reach a printer', () => {
  it('an https page with no local network access, a plain address and nothing else: nothing can', () => {
    expect(noWay()).toBe(true)
    expect(noWay(target({ id: null }))).toBe(true)
  })

  it.each([
    ['signed in', () => { cloudState.account = { id: 'a' } as never }],
    ['the sign-in still being looked at', () => { cloudState.ready = false }],
    ['a stored sign-in not refused, its account not yet had', () => { storeToken('kept') }],
    ['Muon3D has a way for it', () => { m.open.mockReturnValue(true) }],
    ['a held connection', () => { m.held.mockReturnValue(new Promise(() => {})) }],
    ['Bluetooth chosen', () => { m.wants.mockReturnValue(true) }],
    ['Bluetooth held', () => { m.background.mockReturnValue(true) }],
    ['the list of this network not read yet', () => { discoveryState.cloudChecked = false }],
    // KAN-14760: asked, and no answer to go by. A read that failed says nothing about the ways a printer has.
    ['the list of this network asked for, but the read failed', () => { discoveryState.cloudFailed = true; discoveryState.cloudAt = 0 }],
    ['one half of that read failed, the other came', () => { discoveryState.cloudFailed = true }],
    ['the network changed, the new list not read yet', () => { discoveryState.cloudAt = 0 }]
  ])('%s: in doubt', (_, set) => {
    set()
    expect(noWay()).toBe(false)
  })

  it("the page's own origin is reached", () => {
    expect(noWay(target({ apiUrl: location.origin }))).toBe(false)
  })

  it('a secure name is a way until it has not answered in this session', async () => {
    expect(noWay(target({ apiUrl: SECURE }))).toBe(false)
    await tried('late')
    expect(noWay(target({ apiUrl: SECURE }))).toBe(false)
    await tried('unreachable')
    expect(noWay(target({ apiUrl: SECURE }))).toBe(true)
  })

  it('the way without the name counts, unless this page does not have it or it has failed in this session', async () => {
    vi.stubGlobal('WebTransport', class {})
    await listed(row({ wt: { port: 7128, cert_hashes: [HASH] } }))
    expect(noWay()).toBe(false)
    noteLanTry(ID, 'missing')
    expect(noWay()).toBe(true)
    noteLanTry(ID, 'failed')
    expect(noWay()).toBe(true)
    vi.unstubAllGlobals()
  })

  it('a failure is in doubt again when the list shows the printer anew, or anything answers by its id', async () => {
    const failed = async () => {
      await tried('unreachable')
      expect(noWay(target({ apiUrl: SECURE }))).toBe(true)
    }
    await listed(row())
    await failed()
    await listed(row({ localAddrs: ['192.168.1.21'] }))
    expect(noWay(target({ apiUrl: SECURE }))).toBe(false)
    await failed()
    await listed()
    await listed(row({ localAddrs: ['192.168.1.21'] }))
    expect(noWay(target({ apiUrl: SECURE }))).toBe(false)
    await failed()
    noteSeen(ID, 'http://192.168.1.21')
    expect(noWay(target({ apiUrl: SECURE }))).toBe(false)
  })

  it('a change of network forgets what was tried, and a question still open from before it writes nothing', async () => {
    let answer!: (reach: 'unreachable') => void
    noteLanTry(ID, 'asking')
    noteNameTry(ID, new Promise(resolve => { answer = resolve }))
    window.dispatchEvent(new Event('online'))
    answer('unreachable')
    noteLanTry(ID, 'failed')
    await new Promise(resolve => setTimeout(resolve))
    expect(triesOf(ID)).toEqual({})
  })
})

describe('what a press says where nothing can reach it, and what it sends', () => {
  let log: Array<[string, number]> = []
  let began = 0
  const way = (name: string, after?: number): StopWay => ({
    address: `http://${name}`,
    send: () => {
      log.push([name, Date.now() - began])
      return new Promise<StopAnswer>(resolve => { if (after !== undefined) setTimeout(resolve, after, 'lost') })
    }
  })
  // Typed as the routes' own question, so a case may answer "this" or "other" in its place.
  const unknownWho: StopRoutes['whoIsAt'] = async () => ({ who: 'unknown' })
  const routes = (none: boolean) => ({
    connected: () => ({ id: null }),
    pagePrinter: () => undefined,
    noWay: () => none,
    whoIsAt: unknownWho,
    ways: () => [way('one'), way('two', 100)]
  })
  async function press (none: boolean, over: Partial<ReturnType<typeof routes>> = {}) {
    useStopRoutes({ ...routes(none), ...over })
    log = []
    began = Date.now()
    const seen: string[] = []
    const outcome = sendStop(target({ name: 'Hazel' }))
    const title = () => agreedWords({ ...stopState })?.title ?? stopState.phase
    seen.push(title())
    for (let at = 0; at < CANCEL_AFTER_MS + 500; at += 500) {
      await vi.advanceTimersByTimeAsync(500)
      seen.push(title())
    }
    await outcome
    dismissStop()
    return { seen, log }
  }
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => {
    useStopRoutes(null)
    vi.useRealTimers()
  })

  it('says it did not reach from the start to the end, and sends the same at the same moments', async () => {
    const before = await press(false)
    const after = await press(true)
    expect(after.log).toEqual(before.log)
    expect([...new Set(after.seen)]).toEqual(['The stop did NOT reach Hazel.'])
    expect(before.seen[0]).toBe('sending')
  })

  it('judges the ways only once the first sends have gone', () => {
    const order: string[] = []
    const noted = (name: string): StopWay => ({ address: `http://${name}`, send: () => { order.push(name); return new Promise<StopAnswer>(() => {}) } })
    useStopRoutes({ ...routes(true), noWay: () => { order.push('judged'); return true }, ways: () => [noted('one'), noted('two')] })
    sendStop(target())
    expect(order).toEqual(['one', 'two', 'judged'])
    expect(stopState.noWay).toBe(true)
    dismissStop()
  })

  it('a judgement that throws costs no send: the same, at the same moments', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const before = await press(false)
    const after = await press(false, { noWay: () => { throw new Error('no list') } })
    expect(before.log.length).toBeGreaterThan(2)
    expect(after.log).toEqual(before.log)
    expect(error).toHaveBeenCalled()
    error.mockRestore()
  })

  // "Sent to" an address is said only of a send that was answered or went over an open connection.
  // `heard`: somebody there names itself to the try, as this card is called. `saved`: the printers kept here. With another
  // one kept, at another address, the address is asked who is there also for this card without an id, and says "Birch".
  async function besideAnother (apiUrl: string, heard: boolean, saved?: Array<Record<string, string>>) {
    const sent: Array<[string, number]> = []
    const start = Date.now()
    const byKey: StopWay = { send: () => new Promise<StopAnswer>(resolve => setTimeout(resolve, 50, 'stopped')) }
    const plain: StopWay = {
      address: apiUrl,
      send: (_signal, report) => {
        report?.sent()
        if (heard) report?.named?.(apiUrl, null, 'Garage')
        sent.push(['address', Date.now() - start])
        return new Promise<StopAnswer>(() => {})
      }
    }
    useStopRoutes({ ...routes(false), whoIsAt: async () => ({ who: 'unknown' as const, name: 'Birch' }), ways: t => [t.id ? byKey : plain] })
    const first = sendStop(target({ apiUrl }))
    const second = sendStop(target({ id: null, apiUrl, name: 'Garage', entry: { name: 'Garage', apiUrl }, ...(saved ? { saved: () => saved } : {}) }))
    await vi.advanceTimersByTimeAsync(2500)
    const said = { why: stopState.why, title: agreedWords({ ...stopState })?.title ?? null }
    const answersAs = stopState.answersAs
    await vi.advanceTimersByTimeAsync(CANCEL_AFTER_MS)
    await Promise.all([first, second])
    dismissStop()
    return { sent, said, answersAs }
  }

  it.each([
    ['a secure name that was never looked up', SECURE, false],
    ['a secure name with no answer to the send', SECURE, true],
    ['a plain address where nobody was heard', 'http://192.168.1.20', false]
  ])('%s: "not confirmed yet", never "sent to", and it sends the same', async (_, apiUrl, heard) => {
    const before = await besideAnother('http://192.168.1.20', true)
    const after = await besideAnother(apiUrl, heard)
    expect(before.said.why).toBe('unproven')
    expect(after.said).toEqual({ why: 'unconfirmed', title: 'Garage: not confirmed yet. Still trying.' })
    expect(after.sent).toEqual(before.sent)
    expect(after.sent).toHaveLength(1)
  })

  it.each([
    ['is answered', 'http://one', 'error' as const],
    ['leaves by a way with no address, with no answer', undefined, undefined]
  ])('"did NOT reach" holds only while true: a try that %s brings the ordinary words', async (_, address, answer) => {
    vi.useFakeTimers()
    const later: StopWay = {
      address,
      send: (_signal, report) => new Promise<StopAnswer>(resolve => {
        setTimeout(() => {
          report?.sent()
          if (answer) resolve(answer)
        }, 1000)
      })
    }
    useStopRoutes({ ...routes(true), ways: () => [later] })
    const outcome = sendStop(target())
    expect(agreedWords({ ...stopState })?.title).toBe('The stop did NOT reach Hazel.')
    await vi.advanceTimersByTimeAsync(2500)
    expect(agreedWords({ ...stopState })?.title).toBe('Hazel: not confirmed yet. Still trying.')
    await vi.advanceTimersByTimeAsync(CANCEL_AFTER_MS)
    await outcome
    dismissStop()
  })

  it('somebody who named itself at the address stays said: "<X> answers there"', async () => {
    const apiUrl = 'http://192.168.1.20'
    const named = await besideAnother(apiUrl, false, [{ name: 'Garage', apiUrl }, { name: 'Oak', apiUrl: 'http://192.168.1.30', endpointId: 'oak' }])
    expect(named.said.why).toBe('unproven')
    expect(named.answersAs).toBe('Birch')
  })

  const later = <T>(ms: number, value: T) => new Promise<T>(resolve => setTimeout(resolve, ms, value))

  /** What the notice says 2.5 s into a press where nothing could reach the printer, with one way. */
  async function said (way: StopWay, over: Partial<ReturnType<typeof routes>> = {}) {
    vi.useFakeTimers()
    useStopRoutes({ ...routes(true), ...over, ways: () => [way] })
    const outcome = sendStop(target())
    await vi.advanceTimersByTimeAsync(2500)
    const title = agreedWords({ ...stopState })?.title
    await vi.advanceTimersByTimeAsync(CANCEL_AFTER_MS)
    await outcome
    dismissStop()
    return title
  }
  const silent = () => new Promise<StopAnswer>(() => {})

  it('a name heard by a try ends "did NOT reach"', async () => {
    const way: StopWay = { send: (_signal, report) => { setTimeout(() => report?.named?.('http://one', 'oak', 'Oak'), 1000); return silent() } }
    expect(await said(way)).not.toBe('The stop did NOT reach Hazel.')
  })

  it('an answer naming its own id ends "did NOT reach", with nothing sent again', async () => {
    const way: StopWay = { address: 'http://one', send: silent }
    expect(await said(way, { whoIsAt: async () => ({ who: 'this' as const }) })).toBe('Hazel: nothing sent yet. Still trying.')
  })

  it('a try that only asks, with no answer, does not end it', async () => {
    const way: StopWay = { asksItself: true, send: (_signal, report) => { report?.sent(); return silent() } }
    expect(await said(way)).toBe('The stop did NOT reach Hazel.')
  })

  it('an answer that comes as the press ends counts for its notice', async () => {
    vi.useFakeTimers()
    // Only the first try is answered, long after the next ones have gone beside it, as the press ends.
    let tries = 0
    const way: StopWay = {
      address: 'http://one',
      send: signal => new Promise<StopAnswer>(resolve => { if (!tries++) signal.addEventListener('abort', () => resolve('error')) })
    }
    useStopRoutes({ ...routes(true), ways: () => [way] })
    const outcome = sendStop(target())
    await vi.advanceTimersByTimeAsync(CANCEL_AFTER_MS - 100)
    expect(stopState.noWay).toBe(true)
    await vi.advanceTimersByTimeAsync(200)
    expect(stopState.noWay).toBe(false)
    expect(agreedWords({ ...stopState })?.title).not.toBe('The stop did NOT reach Hazel.')
    await outcome
    dismissStop()
  })

  it('the question before a retry answers while another press is confirmed there: that try still goes, once', async () => {
    vi.useFakeTimers()
    const apiUrl = 'http://192.168.1.20'
    let sends = 0
    const plain: StopWay = { address: apiUrl, send: () => { sends += 1; return later(10, 'lost' as const) } }
    const byKey: StopWay = { send: () => later(850, 'stopped' as const) }
    useStopRoutes({ ...routes(false), whoIsAt: () => later(500, { who: 'unknown' as const }), ways: t => [t.id ? byKey : plain] })
    const second = sendStop(target({ id: null, apiUrl, name: 'Garage', notSame: ['elm'] }))
    const first = sendStop(target({ id: 'oak', apiUrl, name: 'Oak' }))
    await vi.advanceTimersByTimeAsync(CANCEL_AFTER_MS + 500)
    await Promise.all([first, second])
    dismissStop()
    expect(sends).toBe(2)
  })

  it('the question before a retry answers "nobody" after a printer saved nowhere took the stop there: that try still goes, once', async () => {
    vi.useFakeTimers()
    const apiUrl = 'http://192.168.1.20'
    let sends = 0
    const plain: StopWay = { address: apiUrl, send: () => { sends += 1; return later(10, 'lost' as const) } }
    // Another way to the same address: whoever is there says who it is and takes the stop while that question runs.
    const other: StopWay = {
      address: apiUrl,
      line: true,
      send: async (_signal, report) => {
        await later(900, null)
        report?.another?.(apiUrl, { id: 'birch', name: 'Birch' })
        return 'lost'
      }
    }
    useStopRoutes({ ...routes(false), whoIsAt: () => later(500, { who: 'unknown' as const }), ways: () => [plain, other] })
    const outcome = sendStop(target({ id: null, apiUrl, name: 'Garage', notSame: ['elm'] }))
    await vi.advanceTimersByTimeAsync(CANCEL_AFTER_MS + 500)
    await outcome
    dismissStop()
    expect(sends).toBe(2)
  })

  it.each([
    ['a number', 7],
    ['an object', {}]
  ])('%s for an id, as damaged saved data may give: noting who is there throws nothing, and the send goes', async (_, damaged) => {
    vi.useFakeTimers()
    const apiUrl = 'http://one'
    let sends = 0
    const way: StopWay = {
      address: apiUrl,
      send: () => {
        noteSeen(damaged as never, apiUrl)
        sends += 1
        return new Promise<StopAnswer>(() => {})
      }
    }
    useStopRoutes({ ...routes(false), ways: () => [way] })
    const outcome = sendStop(target())
    expect(sends).toBe(1)
    expect(() => triesOf(damaged as never)).not.toThrow()
    await vi.advanceTimersByTimeAsync(CANCEL_AFTER_MS)
    await outcome
    dismissStop()
  })

  it('its own late "Stopped" is said all the same', () => {
    expect(agreedWords({ phase: 'stopped', printerName: 'Hazel', why: null, trying: false, offline: false, otherPrinter: null, noWay: true })?.title).toBe('Hazel stopped.')
  })
})

describe('the line before the list of this network is read (KAN-15010)', () => {
  const SAFARI = 'Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15'
  const FIREFOX = 'Mozilla/5.0 (X11; Linux x86_64; rv:130.0) Gecko/20100101 Firefox/130.0'
  // One with no local network access: it cannot send to a plain address from an https page either.
  const OLD_CHROME = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/100.0.0.0 Safari/537.36'
  let agent: { mockRestore: () => void } | undefined
  const as = (ua: string) => { agent = vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(ua) }
  const words = 'This browser may not reach Hazel. To stop it, use the stop on its own screen if it shows one, or switch it off at the power.'
  const fact = "This browser can't reach Hazel. To stop it, use the stop on its own screen if it shows one, or switch it off at the power."
  const beside = () => {
    useStopRoutes(stopRoutes)
    return mount(NoWayLine, { propsData: { target: () => target(), name: 'Hazel' } })
  }
  beforeEach(() => {
    discoveryState.cloudChecked = false
    discoveryState.cloudAt = 0
  })
  afterEach(() => {
    useStopRoutes(null)
    agent?.mockRestore()
  })

  it.each([['Safari', SAFARI], ['Firefox', FIREFOX]])('KAN-15010 %s: a plain address, the list not read yet: the line stands on first paint', (_, ua) => {
    as(ua)
    const wrapper = beside()
    expect(wrapper.text()).toBe(words)
    wrapper.destroy()
  })

  it('KAN-15010 the list then gives a secure name: the words go and their room stays', async () => {
    as(SAFARI)
    const wrapper = beside()
    expect(wrapper.text()).toBe(words)
    discoveryState.cloudChecked = true
    discoveryState.cloudAt = 1
    await listed(row({ secureName: new URL(SECURE).host }))
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).toBe('')
    expect(wrapper.find('.stop-no-way').exists()).toBe(true)
    wrapper.destroy()
  })

  it('KAN-15010 while the list is on its way the line says "may not"; the list there without a way: "can\'t", in the same room', async () => {
    as(SAFARI)
    const wrapper = beside()
    expect(wrapper.text()).toBe(words)
    const room = wrapper.find('.stop-no-way__held').attributes('data-words')
    expect(room).toBe(words)
    discoveryState.cloudChecked = true
    discoveryState.cloudAt = 1
    await listed(row())
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).toBe(fact)
    expect(wrapper.find('.stop-no-way__held').attributes('data-words')).toBe(room)
    wrapper.destroy()
  })

  it('KAN-15010 the list fails: as before, no line, its room kept', async () => {
    as(SAFARI)
    const wrapper = beside()
    expect(wrapper.text()).toBe(words)
    discoveryState.cloudFailed = true
    ;(wrapper.vm as any).looked += 1
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).toBe('')
    expect(wrapper.find('.stop-no-way').exists()).toBe(true)
    wrapper.destroy()
  })

  it('KAN-15010 by ability, not by name: an older Chrome without local network access shows the line early too', () => {
    as(OLD_CHROME)
    expect(early()).toBe(true)
  })

  it('KAN-15010 a press still waits for the list: what it says and sends is as before', () => {
    as(SAFARI)
    expect(noWay()).toBe(false)
    discoveryState.cloudChecked = true
    discoveryState.cloudAt = 1
    expect(noWay()).toBe(true)
  })

  it('a secure name already known, or a failed read: no line, also early', async () => {
    as(SAFARI)
    expect(early(target({ apiUrl: SECURE }))).toBe(false)
    await tried('unreachable')
    expect(early(target({ apiUrl: SECURE }))).toBe(false)
    forgetTries()
    discoveryState.cloudFailed = true
    expect(early()).toBe(false)
  })
})

describe('the line beside a stop', () => {
  afterEach(() => {
    useStopRoutes(null)
    vi.useRealTimers()
  })

  it('stands where nothing can reach the printer, goes while the notice speaks of it, and goes when a way exists', async () => {
    vi.useFakeTimers()
    let none = true
    useStopRoutes({ connected: () => ({ id: null }), pagePrinter: () => undefined, noWay: () => none, whoIsAt: async () => ({ who: 'unknown' as const }), ways: () => [] })
    const wrapper = mount(NoWayLine, { propsData: { target: () => target(), name: 'Hazel' } })
    expect(wrapper.text()).toBe("This browser can't reach Hazel. To stop it, use the stop on its own screen if it shows one, or switch it off at the power.")
    sendStop(target())
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).toBe('')
    await vi.advanceTimersByTimeAsync(CANCEL_AFTER_MS)
    dismissStop()
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).not.toBe('')
    none = false
    await vi.advanceTimersByTimeAsync(1100)
    expect(wrapper.text()).toBe('')
    expect(wrapper.find('.stop-no-way').exists()).toBe(true)
    wrapper.destroy()
  })

  it('in a menu its room is decided as the menu opens, and no later', async () => {
    vi.useFakeTimers()
    let none = false
    useStopRoutes({ connected: () => ({ id: null }), pagePrinter: () => undefined, noWay: () => none, whoIsAt: async () => ({ who: 'unknown' as const }), ways: () => [] })
    const wrapper = mount(NoWayLine, { propsData: { target: () => target(), name: 'Hazel', open: true } })
    const room = () => wrapper.find('.stop-no-way').exists()
    none = true
    await vi.advanceTimersByTimeAsync(1100)
    expect(room()).toBe(false)
    await wrapper.setProps({ open: false })
    await wrapper.setProps({ open: true })
    expect(room()).toBe(true)
    expect(wrapper.text()).not.toBe('')
    none = false
    await vi.advanceTimersByTimeAsync(1100)
    expect(room()).toBe(true)
    expect(wrapper.text()).toBe('')
    wrapper.destroy()
  })

  it('its room stays while there is for a moment nobody the stop would be for', async () => {
    vi.useFakeTimers()
    let who: StopTarget | null = target()
    useStopRoutes({ connected: () => ({ id: null }), pagePrinter: () => undefined, noWay: () => true, whoIsAt: async () => ({ who: 'unknown' as const }), ways: () => [] })
    const wrapper = mount(NoWayLine, { propsData: { target: () => who, name: 'Hazel', open: true } })
    who = null
    await vi.advanceTimersByTimeAsync(1100)
    expect(wrapper.find('.stop-no-way').exists()).toBe(true)
    who = target()
    await vi.advanceTimersByTimeAsync(1100)
    expect(wrapper.find('.stop-no-way').exists()).toBe(true)
    expect(wrapper.text()).not.toBe('')
    wrapper.destroy()
  })
})
