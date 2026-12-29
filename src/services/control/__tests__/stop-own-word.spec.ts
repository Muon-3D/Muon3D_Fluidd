import Vue from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ASKS_FOR_MS, CANCEL_AFTER_MS, askWhoTheSocketIs, dismissStop, forgetSocket, sendStop, stopState, useStopRoutes,
  type StopAnswer, type StopReport, type StopRoutes, type StopTarget, type StopWay
} from '../emergency-stop'
import { noteOpenStarted } from '@/services/printer-pages/generation'
import { forgetAddresses, namedLast } from '../connection-proof'
import { MANAGED_API_URL } from '@/services/muon-cloud/origin'

// KAN-14331: a stop is confirmed by the printer's own word: who said it, where, and when that was asked.
// Every answer comes at the moment a test gives it, so each order of two answers can be played.

const page = vi.hoisted(() => ({ stop: vi.fn(), said: vi.fn() }))
vi.mock('@/api/socketActions', () => ({ SocketActions: { printerEmergencyStop: page.stop, serverMuonIdentity: page.said } }))

const HERE = 'http://hazel.local'
type Who = Awaited<ReturnType<StopRoutes['whoIsAt']>>
const THIS: Who = { who: 'this' }
const OAK: Who = { who: 'other', name: 'Oak', id: 'oak' }
const NOBODY: Who = { who: 'unknown' }

const NAMES: Record<string, string> = { oak: 'Oak', hazel: 'Hazel', elm: 'Elm', learned: 'Rowan' }

const never = () => new Promise<never>(() => {})
const later = <T>(ms: number, value: T) => new Promise<T>(resolve => setTimeout(resolve, ms, value))
const run = (ms: number) => vi.advanceTimersByTimeAsync(ms)

/** What each question of who is at the address comes to, one after the other: the time it takes, and the answer. The last one stands. */
let answers: Array<[number, Who]>
/** When each was asked, in ms since the press. */
let askedAt: number[]
let ways: StopWay[]
/** What an id learned during the press opens. */
let lateWays: StopWay[]
/** Every saved printer, as the page has them. */
let savedHere: Array<{ name: string, apiUrl: string, endpointId?: string }>
let known: string[]
/** The printer Control is connected to. */
let connectedId: string
let began: number
const socket = { connection: null as { readyState: number } | null, retryNow: vi.fn(), replaceIfSilentSince: vi.fn(), close: vi.fn() }
const before = Vue.$socket

const target = (over: Partial<StopTarget> = {}): StopTarget => ({ id: 'hazel', apiUrl: HERE, name: 'Hazel', store: null, ...over })
/** The page is on this printer, so its connection carries the stop as well. */
const onPage = (instances: object[] = []) => ({ store: { state: { config: { apiUrl: HERE, instances } }, getters: {} } })
/** The plain request to the address. */
const request = (...each: Array<[number, StopAnswer]>): StopWay => ({
  address: HERE,
  send: () => {
    const next = each.length > 1 ? each.shift()! : each[0]
    return next ? later(...next) : never()
  }
})
/** The stop's own connection to the address: who is there, and its answer, are said on it. */
const own = (ms: number, id: string, name = id): StopWay => ({
  address: HERE,
  line: true,
  send: async (_signal, report) => {
    await later(ms, null)
    report?.named?.(HERE, id, name)
    report?.heard?.({ id, name })
    report?.from?.(HERE)
    report?.over?.()
    return 'stopped'
  }
})
const byKey = (ms: number): StopWay => ({ send: () => later(ms, 'stopped' as const) })

function press (over: Partial<StopTarget> = {}) {
  const outcome = { is: '' }
  began = Date.now()
  sendStop(target(over)).then(o => { outcome.is = o })
  return outcome
}
/** Every phase the notice goes through until the press is over, looked at each `step` ms. */
async function phases (ms = CANCEL_AFTER_MS + 1000, step = 10) {
  const seen: string[] = []
  for (let at = 0; at < ms; at += step) {
    if (seen[seen.length - 1] !== stopState.phase) seen.push(stopState.phase)
    await run(step)
  }
  return seen
}
/** The page's connection is made again, and takes a stop at once. It says who it is after `ms`, or never. */
function opensAgain (says?: [number, string], name = says && NAMES[says[1]]) {
  socket.connection = { readyState: 1 }
  forgetSocket()
  page.stop.mockImplementation(async () => ({ result: 'ok' }))
  page.said.mockImplementation(() => says ? later(says[0], { endpoint_id: says[1], name }) : never())
  askWhoTheSocketIs(HERE)
}

beforeEach(() => {
  vi.useFakeTimers()
  Vue.$socket = socket as never
  socket.connection = null
  // Nothing an earlier test's connection said at the address carries over.
  noteOpenStarted()
  page.stop.mockResolvedValue(undefined)
  page.said.mockImplementation(never)
  answers = [[20, THIS]]
  askedAt = []
  ways = []
  lateWays = []
  savedHere = []
  known = ['hazel', 'oak']
  connectedId = 'hazel'
  useStopRoutes({
    connected: () => ({ id: connectedId }),
    pagePrinter: () => undefined,
    knows: id => known.includes(id),
    nameOf: id => NAMES[id] ?? null,
    saved: () => savedHere,
    whoIsAt: () => {
      askedAt.push(Date.now() - began)
      return later(...(answers.length > 1 ? answers.shift()! : answers[0]))
    },
    ways: t => t.id === 'learned' ? lateWays : ways
  })
})
afterEach(async () => {
  await run(CANCEL_AFTER_MS + 2000)
  dismissStop()
  useStopRoutes(null)
  Vue.$socket = before
  vi.clearAllMocks()
  vi.useRealTimers()
})

describe('a connection made during the press is judged by what was asked after it opened', () => {
  it('an answer from before it opened confirms nothing', async () => {
    ways = [request([50, 'lost'])]
    answers = [[100, THIS], [0, NOBODY]]
    const outcome = press(onPage())
    await run(290)
    opensAgain()
    expect(await phases()).not.toContain('stopped')
    expect(outcome.is).toBe('failed')
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven' })
  })

  it('nor one that was asked before it opened and answered after', async () => {
    ways = [request([50, 'lost'])]
    answers = [[320, THIS], [0, NOBODY]]
    press(onPage())
    await run(290)
    opensAgain()
    expect(await phases()).not.toContain('stopped')
  })

  it('it is asked again, and that answer does', async () => {
    ways = [request([50, 'lost'])]
    answers = [[100, THIS], [30, THIS]]
    press(onPage())
    await run(290)
    opensAgain()
    await run(60)
    expect(stopState.phase).toBe('stopped')
    expect(askedAt[1]).toBeGreaterThanOrEqual(290)
  })

  it('a request that is sent again goes by the question asked beside it, not by the one before', async () => {
    ways = [request([50, 'lost'], [10, 'stopped'])]
    answers = [[20, THIS], [30, OAK]]
    const outcome = press()
    expect(await phases()).not.toContain('stopped')
    expect(outcome.is).toBe('failed')
  })
})

describe('two printers have named themselves at the address', () => {
  it('taken back once: a notice that was closed after that does not come back', async () => {
    ways = [request([400, 'stopped']), own(30, 'hazel')]
    answers = [[80, OAK]]
    press()
    await run(100)
    expect(stopState.phase).toBe('failed')
    dismissStop()
    await run(1000)
    expect(stopState.phase).toBe('idle')
  })

  it('"Stopped" was taken back, and the other one takes the stop as well: it is not said again', async () => {
    // Hazel over the stop's own connection; the request is answered by Oak, who says so a moment later.
    ways = [request([50, 'stopped']), own(30, 'hazel')]
    answers = [[80, OAK]]
    press()
    expect(await phases()).toEqual(['sending', 'stopped', 'failed'])
    expect(stopState.why).not.toBe('elsewhere')
  })

  it('the other one took it first, and this one answers after: never "Stopped"', async () => {
    ways = [request([10, 'stopped']), own(60, 'hazel')]
    answers = [[20, OAK]]
    press()
    expect(await phases()).toEqual(['sending', 'failed'])
  })

  it('the page\'s own connection answers late, as the other one: not said again', async () => {
    socket.connection = { readyState: 1 }
    page.stop.mockImplementation(() => later(200, { result: 'ok' }))
    ways = [own(30, 'hazel')]
    answers = [[90, OAK]]
    press(onPage())
    await run(150)
    expect(stopState.phase).toBe('failed')
    page.said.mockImplementation(() => later(20, { endpoint_id: 'oak', name: 'Oak' }))
    expect(await phases()).toEqual(['failed'])
  })

  it('the printer\'s own key proves it: said again, and it stands', async () => {
    ways = [request([50, 'stopped']), own(30, 'hazel'), byKey(200)]
    // The way by its key had its answer on the way as the press ended.
    answers = [[80, OAK]]
    press()
    await run(CANCEL_AFTER_MS)
    expect(stopState.phase).toBe('stopped')
  })
})

describe('a name heard on the page\'s own connection counts at its address', () => {
  it('it is another printer\'s, so it is left, and then this one answers there: never "Stopped"', async () => {
    ways = [request([50, 'lost'], [100, 'stopped'])]
    answers = [[400, THIS]]
    press(onPage())
    await run(150)
    opensAgain([10, 'oak'])
    expect(await phases()).not.toContain('stopped')
    expect(stopState).toMatchObject({ phase: 'failed', socketOther: true, there: 'Oak' })
  })

  it('this one first, and then the connection says another one: taken back', async () => {
    ways = [own(30, 'hazel')]
    answers = [[600, NOBODY]]
    press(onPage())
    await run(100)
    expect(stopState.phase).toBe('stopped')
    opensAgain([10, 'oak'])
    await run(50)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven' })
  })
})

describe('"Stopped" by an address\'s word: asked once more', () => {
  it('another printer names itself then: taken back', async () => {
    ways = [request([10, 'stopped'])]
    answers = [[20, THIS], [40, OAK]]
    press()
    await run(25)
    expect(stopState.phase).toBe('stopped')
    await run(50)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven', socketOther: true, there: 'Oak' })
  })

  it('it is this one again, or nobody says anything: it stands', async () => {
    for (const again of [THIS, NOBODY]) {
      ways = [request([10, 'stopped'])]
      answers = [[20, THIS], [40, again]]
      askedAt = []
      press()
      await run(CANCEL_AFTER_MS)
      expect(stopState.phase).toBe('stopped')
      expect(askedAt).toHaveLength(2)
    }
  })

  it('a late "ok" by the answer asked with its send, the address silent when asked once more: "Stopped" stays', async () => {
    ways = [request([3000, 'stopped'])]
    answers = [[20, THIS], [40, NOBODY]]
    press()
    await run(2900)
    expect(stopState.phase).not.toBe('stopped')
    await run(200)
    expect(stopState.phase).toBe('stopped')
    await run(CANCEL_AFTER_MS)
    expect(stopState.phase).toBe('stopped')
    expect(askedAt.length).toBeGreaterThan(1)
  })

  it('an answer that takes longer than a second changes nothing any more', async () => {
    ways = [request([10, 'stopped'])]
    answers = [[20, THIS], [1100, OAK]]
    press()
    await run(CANCEL_AFTER_MS)
    expect(stopState.phase).toBe('stopped')
  })

  it('the question once more gets no answer, and the one beside the stop names a printer saved here as another 300 ms after "Stopped": taken back', async () => {
    savedHere = [{ name: 'Hazel', apiUrl: HERE, endpointId: 'hazel' }, { name: 'Oak', apiUrl: 'http://oak.local', endpointId: 'oak' }]
    // The request asks who is there beside its stop at once; its stop is never answered. Its own connection stops at 30 ms.
    ways = [request(), own(30, 'hazel')]
    answers = [[330, OAK], [5000, NOBODY]]
    press()
    await run(40)
    expect(stopState.phase).toBe('stopped')
    await run(250)
    expect(stopState.phase).toBe('stopped')
    await run(100)
    expect(stopState.phase).toBe('failed')
  })

  it('a stop sent again is asked about by itself: its answer names a printer saved here as another in the second asked once more, which gets no answer: taken back', async () => {
    savedHere = [{ name: 'Hazel', apiUrl: HERE, endpointId: 'hazel' }, { name: 'Oak', apiUrl: 'http://oak.local', endpointId: 'oak' }]
    // The request is lost at 10 ms and sent again at about 310 ms, while the first answer still stands: that stop is asked
    // about by itself, and the answer comes about 300 ms after its own connection has stopped at 800 ms.
    ways = [request([10, 'lost'], [60_000, 'lost']), own(800, 'hazel')]
    answers = [[20, THIS], [800, OAK], [5000, NOBODY]]
    press()
    await run(900)
    expect(stopState.phase).toBe('stopped')
    await run(100)
    expect(stopState.phase).toBe('stopped')
    await run(400)
    expect(stopState.phase).toBe('failed')
    expect(askedAt).toHaveLength(3)
  })

  it('a printer saved here as another names itself over the page\'s connection 300 ms after "Stopped": taken back', async () => {
    savedHere = [{ name: 'Hazel', apiUrl: HERE, endpointId: 'hazel' }, { name: 'Oak', apiUrl: 'http://oak.local', endpointId: 'oak' }]
    ways = [own(30, 'hazel')]
    answers = [[5000, NOBODY]]
    press(onPage())
    await run(40)
    expect(stopState.phase).toBe('stopped')
    await run(290)
    opensAgain([0, 'oak'])
    await run(50)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven' })
  })

  it('a second way\'s stop is answered after "Stopped", and who is there says another printer took it: taken back', async () => {
    savedHere = [{ name: 'Hazel', apiUrl: HERE, endpointId: 'hazel' }, { name: 'Oak', apiUrl: 'http://oak.local', endpointId: 'oak' }]
    // The request asks who is there beside its stop at once: Oak, at 350 ms. Its own connection stops at 30 ms.
    ways = [own(30, 'hazel'), request([300, 'stopped'])]
    answers = [[350, OAK], [5000, NOBODY]]
    press()
    await run(40)
    expect(stopState.phase).toBe('stopped')
    await run(400)
    expect(stopState.phase).toBe('failed')
  })

  it('in the second asked once more, an answer with no id but another real name: taken back', async () => {
    savedHere = [{ name: 'Hazel', apiUrl: HERE, endpointId: 'hazel' }]
    ways = [request([10, 'stopped'])]
    answers = [[20, THIS], [40, { who: 'unknown', name: 'Oak' }]]
    press()
    await run(25)
    expect(stopState.phase).toBe('stopped')
    await run(100)
    expect(stopState.phase).toBe('failed')
  })

  it('the question once more gets no answer, and another printer saved here is named 3 s after "Stopped": taken back, and kept for no later press', async () => {
    forgetAddresses()
    savedHere = [{ name: 'Hazel', apiUrl: HERE, endpointId: 'hazel' }, { name: 'Oak', apiUrl: 'http://oak.local', endpointId: 'oak' }]
    // The request asks who is there beside its stop at once: Oak, 3 s after its own connection has stopped at 30 ms.
    ways = [own(30, 'hazel'), request()]
    answers = [[3030, OAK], [5000, NOBODY]]
    press()
    await run(40)
    expect(stopState.phase).toBe('stopped')
    await run(2900)
    expect(stopState.phase).toBe('stopped')
    await run(200)
    expect(stopState.phase).toBe('failed')
    expect(namedLast(HERE)).not.toBe('oak')
  })

  it('the question once more answers that it is this one, and another printer is named 3 s after "Stopped": taken back all the same', async () => {
    savedHere = [{ name: 'Hazel', apiUrl: HERE, endpointId: 'hazel' }, { name: 'Oak', apiUrl: 'http://oak.local', endpointId: 'oak' }]
    ways = [own(30, 'hazel'), request()]
    answers = [[3030, OAK], [20, THIS]]
    press()
    await run(100)
    expect(stopState.phase).toBe('stopped')
    await run(2840)
    expect(stopState.phase).toBe('stopped')
    await run(200)
    expect(stopState.phase).toBe('failed')
  })

  it('"Stopped" by another press\'s word, and this press\'s stop is answered by another printer 500 ms later: taken back', async () => {
    savedHere = [{ name: 'Hazel', apiUrl: HERE, endpointId: 'hazel' }, { name: 'Oak', apiUrl: 'http://oak.local', endpointId: 'oak' }]
    // The first press stops by its own connection at 500 ms. The second one's request is answered at 900 ms, and who is
    // there, asked beside it, says Oak at 1000 ms.
    ways = [own(500, 'hazel')]
    press()
    await run(1)
    ways = [request([900, 'stopped'])]
    answers = [[1000, OAK], [5000, NOBODY]]
    press()
    await run(600)
    expect(stopState.phase).toBe('stopped')
    await run(500)
    expect(stopState.phase).toBe('failed')
  })

  it('the one beside the stop names a printer saved here as another 1.5 s after "Stopped", the question once more being over: taken back, not confirmed', async () => {
    savedHere = [{ name: 'Hazel', apiUrl: HERE, endpointId: 'hazel' }, { name: 'Oak', apiUrl: 'http://oak.local', endpointId: 'oak' }]
    ways = [request(), own(30, 'hazel')]
    // The question once more, at 30 ms, gets no answer within its second.
    answers = [[1530, OAK], [5000, NOBODY]]
    press()
    await run(1500)
    expect(stopState.phase).toBe('stopped')
    await run(100)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven' })
  })

  it('"this" at 50 ms, then a printer saved here as another names itself there at 1.5 s: "Stopped" is taken back', async () => {
    savedHere = [{ name: 'Hazel', apiUrl: HERE, endpointId: 'hazel' }, { name: 'Oak', apiUrl: 'http://oak.local', endpointId: 'oak' }]
    // Its own connection says it is Hazel and stops at 50 ms; the question beside the request, whose stop is never answered,
    // names Oak at 1.5 s, after the question once more (50 ms to 1.05 s) has had no answer.
    ways = [request(), own(50, 'hazel')]
    answers = [[1500, OAK], [5000, NOBODY]]
    press()
    await run(100)
    expect(stopState.phase).toBe('stopped')
    await run(1350)
    expect(stopState.phase).toBe('stopped')
    await run(100)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven' })
  })

  it('a late "ok" from the address, which names a printer saved here as another, after the press: "Stopped" is taken back', async () => {
    savedHere = [{ name: 'Hazel', apiUrl: HERE, endpointId: 'hazel' }, { name: 'Oak', apiUrl: 'http://oak.local', endpointId: 'oak' }]
    // Its own connection stops at 30 ms. The request's stop is answered at 1.5 s; who took it is answered at 1.55 s: Oak.
    ways = [request([1500, 'stopped']), own(30, 'hazel')]
    answers = [[1550, OAK], [5000, NOBODY]]
    press()
    await run(1500)
    expect(stopState.phase).toBe('stopped')
    await run(100)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven' })
  })

  it('"Stopped" proven by the card\'s own key stays when another printer answers late, and that one is named beside it', async () => {
    savedHere = [{ name: 'Hazel', apiUrl: HERE, endpointId: 'hazel' }, { name: 'Oak', apiUrl: 'http://oak.local', endpointId: 'oak' }]
    // Its own key stops it at 30 ms. The request's stop is answered at 1.5 s; who took it is answered at 1.55 s: Oak.
    ways = [byKey(30), request([1500, 'stopped'])]
    answers = [[1550, OAK], [5000, NOBODY]]
    press({ name: 'Front desk', savedName: 'Hazel' })
    await run(1500)
    expect(stopState).toMatchObject({ phase: 'stopped', printerName: 'Front desk', otherPrinter: null })
    await run(100)
    // The late notice names the card by its saved name.
    expect(stopState).toMatchObject({ phase: 'stopped', printerName: 'Hazel', otherPrinter: 'Oak' })
  })

  it('ended not confirmed, then a late "ok" from a printer saved here as another at its address: it is named, never "Stopped"', async () => {
    savedHere = [{ name: 'Hazel', apiUrl: HERE, endpointId: 'hazel' }, { name: 'Oak', apiUrl: 'http://oak.local', endpointId: 'oak' }]
    // Nothing answers within the press; the request's stop is answered at 6.5 s, and who took it is then asked: Oak.
    ways = [request([6500, 'stopped'])]
    answers = [[20, NOBODY], [100, OAK]]
    const outcome = press()
    const seen = new Set<string>()
    for (let at = 0; at < 6400; at += 100) { await run(100); seen.add(stopState.phase) }
    expect(stopState.phase).toBe('failed')
    expect(stopState.otherPrinter).toBeNull()
    await run(300)
    seen.add(stopState.phase)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'elsewhere', otherPrinter: 'Oak', trying: false })
    expect(seen).not.toContain('stopped')
    expect(outcome.is).toBe('failed')
  })

  it('an "ok" at 5.9 s, the address naming a printer saved here as another to a try beside it: that one is named as soon as heard, never "Stopped"', async () => {
    savedHere = [{ name: 'Hazel', apiUrl: HERE, endpointId: 'hazel' }, { name: 'Oak', apiUrl: 'http://oak.local', endpointId: 'oak' }]
    ways = [request([5900, 'stopped'])]
    // The question beside the first send gets no name. The next try goes beside it at 2.3 s, and its own question names Oak.
    answers = [[20, NOBODY], [600, OAK]]
    press()
    const seen = new Set<string>()
    for (let at = 0; at < 6400; at += 100) { await run(100); seen.add(stopState.phase) }
    expect(stopState).toMatchObject({ phase: 'failed', otherPrinter: 'Oak' })
    await run(200)
    seen.add(stopState.phase)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'elsewhere', otherPrinter: 'Oak' })
    expect(seen).not.toContain('stopped')
  })

  it('"Stopped" by another press\'s word, then this press\'s late "ok" whose answer names a printer saved here as another: that answer alone takes it back', async () => {
    savedHere = [{ name: 'Hazel', apiUrl: HERE, endpointId: 'hazel' }, { name: 'Oak', apiUrl: 'http://oak.local', endpointId: 'oak' }]
    // The first press stops over its own connection at 30 ms. The second has named nobody at the address itself, so Oak's
    // name there makes no two printers of it: only what its late "ok" comes to can take its "Stopped" back.
    ways = [own(30, 'hazel')]
    press()
    await run(5)
    ways = [request([1500, 'stopped'])]
    // The second press's question beside its stop, the first press's question once more, and who took the late "ok".
    answers = [[20, NOBODY], [5000, NOBODY], [50, OAK]]
    press()
    await run(100)
    expect(stopState.phase).toBe('stopped')
    await run(1400)
    expect(stopState.phase).toBe('stopped')
    await run(100)
    expect(stopState.phase).toBe('failed')
  })

  it('a newer press of the same card is shown: the older press\'s late "ok" from another printer leaves its notice alone', async () => {
    savedHere = [{ name: 'Hazel', apiUrl: HERE, endpointId: 'hazel' }, { name: 'Oak', apiUrl: 'http://oak.local', endpointId: 'oak' }]
    ways = [request([6500, 'stopped'])]
    answers = [[20, NOBODY], [100, OAK]]
    press()
    await run(6100)
    // The newer press has no way that goes by the address, so it asks nobody there.
    ways = [{ send: () => never() }]
    press()
    await run(10)
    expect(stopState.phase).toBe('sending')
    await run(600)
    expect(stopState).toMatchObject({ phase: 'sending', why: null, otherPrinter: null })
  })

  it('"Stopped" by another press\'s word, which asks nothing once more: this press\'s question beside its stop names a printer saved here as another later, taken back, not confirmed', async () => {
    savedHere = [{ name: 'Hazel', apiUrl: HERE, endpointId: 'hazel' }, { name: 'Oak', apiUrl: 'http://oak.local', endpointId: 'oak' }]
    let calls = 0
    // The first press stops over this connection at 30 ms. On the second one Hazel names herself and its stop is never answered.
    const first: StopWay = {
      address: HERE,
      line: true,
      send: async (signal, report) => {
        if (!calls++) return own(30, 'hazel').send(signal, report)
        await later(5, null)
        report?.named?.(HERE, 'hazel', 'Hazel')
        return never()
      }
    }
    ways = [request(), first]
    // The first press's question beside its stop, the second press's, and the first press's question once more.
    answers = [[5000, NOBODY], [600, OAK], [5000, NOBODY]]
    press()
    await run(10)
    press()
    await run(100)
    expect(stopState.phase).toBe('stopped')
    await run(600)
    expect(stopState.phase).toBe('failed')
  })

  it('a stop sent again is asked about by itself, and its answer names a printer saved here as another after the second asked once more: taken back, not confirmed', async () => {
    savedHere = [{ name: 'Hazel', apiUrl: HERE, endpointId: 'hazel' }, { name: 'Oak', apiUrl: 'http://oak.local', endpointId: 'oak' }]
    // Sent again at about 310 ms; its answer comes at about 2.3 s, long after the question once more (800 ms to 1.8 s).
    ways = [request([10, 'lost'], [60_000, 'lost']), own(800, 'hazel')]
    answers = [[20, THIS], [2000, OAK], [5000, NOBODY]]
    press()
    await run(2200)
    expect(stopState.phase).toBe('stopped')
    await run(400)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven' })
  })

  it('one proven by the printer\'s own key asks nobody', async () => {
    ways = [byKey(10)]
    press()
    await run(CANCEL_AFTER_MS)
    expect(stopState.phase).toBe('stopped')
    expect(askedAt).toEqual([])
  })

  describe('a printer saved without an id, on the connection that was open at the press', () => {
    /** It says it is Hazel, and takes the stop after `ms`. */
    const open = async (ms: number) => {
      socket.connection = { readyState: 1 }
      page.stop.mockImplementation(() => later(ms, { result: 'ok' }))
      page.said.mockResolvedValue({ endpoint_id: 'hazel', name: 'Hazel' })
      ways = [request()]
      askWhoTheSocketIs(HERE)
      await run(1)
    }

    it('asked once more there: another one takes it back', async () => {
      await open(0)
      answers = [[10, NOBODY], [40, OAK]]
      press({ id: null, ...onPage() })
      await run(20)
      expect(stopState.phase).toBe('stopped')
      await run(60)
      expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven' })
    })

    it('a stop sent again is asked about by itself, and another real name answers in the second asked once more: taken back', async () => {
      await open(500)
      // Lost at 10 ms and sent again at about 310 ms, while the first answer still stands.
      ways = [request([10, 'lost'], [60_000, 'lost'])]
      savedHere = [{ name: 'Oak', apiUrl: 'http://oak.local', endpointId: 'oak' }]
      const oakByName: Who = { who: 'unknown', name: 'Oak' }
      answers = [[20, THIS], [700, oakByName], [5000, NOBODY]]
      press({ id: null, ...onPage([{ name: 'Hazel', apiUrl: HERE }]) })
      await run(600)
      expect(stopState.phase).toBe('stopped')
      await run(300)
      expect(stopState.phase).toBe('stopped')
      await run(400)
      expect(stopState.phase).toBe('failed')
    })

    it('another printer saved here names itself over a connection made again 300 ms after "Stopped": taken back', async () => {
      await open(0)
      savedHere = [{ name: 'Oak', apiUrl: 'http://oak.local', endpointId: 'oak' }]
      answers = [[10, NOBODY], [5000, NOBODY]]
      press({ id: null, ...onPage([{ name: 'Hazel', apiUrl: HERE }]) })
      await run(20)
      expect(stopState.phase).toBe('stopped')
      await run(300)
      opensAgain([0, 'oak'])
      await run(50)
      expect(stopState.phase).toBe('failed')
    })

    it('a stop sent again is asked about by itself, and another real name answers after the second asked once more: taken back', async () => {
      await open(500)
      ways = [request([10, 'lost'], [60_000, 'lost'])]
      savedHere = [{ name: 'Oak', apiUrl: 'http://oak.local', endpointId: 'oak' }]
      const oakByName: Who = { who: 'unknown', name: 'Oak' }
      // Sent again at about 310 ms; the answer comes at about 2.3 s, after the question once more (500 ms to 1.5 s).
      answers = [[20, THIS], [2000, oakByName], [5000, NOBODY]]
      press({ id: null, ...onPage([{ name: 'Hazel', apiUrl: HERE }]) })
      await run(2200)
      expect(stopState.phase).toBe('stopped')
      await run(400)
      expect(stopState.phase).toBe('failed')
    })

    it('another one has named itself there before the answer came: never "Stopped"', async () => {
      await open(100)
      answers = [[40, OAK]]
      press({ id: null, ...onPage() })
      expect(await phases()).toEqual(['sending', 'failed'])
    })

    it('nobody else there: it stands', async () => {
      await open(0)
      answers = [[40, THIS]]
      press({ id: null, ...onPage() })
      expect(await phases()).toEqual(['sending', 'stopped'])
    })
  })
})

describe('the page\'s connection took the stop and has not said who it is', () => {
  const taken = async (after: () => void) => {
    socket.connection = { readyState: 1 }
    page.stop.mockResolvedValue({ result: 'ok' })
    ways = [request()]
    answers = [[400, THIS], [0, NOBODY]]
    const outcome = press(onPage())
    await run(200)
    after()
    return outcome
  }

  it('its address says it is this one while it is still open: stopped', async () => {
    const outcome = await taken(() => {})
    await run(CANCEL_AFTER_MS)
    expect(outcome.is).toBe('stopped')
  })

  it.each([
    ['it is lost', () => { socket.connection = null }],
    ['it has closed', () => { socket.connection!.readyState = 3 }],
    ['it is lost, and a new one says it is this one but never takes the stop', () => {
      opensAgain([10, 'hazel'])
      page.stop.mockImplementation(never)
    }]
  ])('%s before that: what was taken on it stays unproven', async (_, then) => {
    const outcome = await taken(then)
    expect(await phases()).not.toContain('stopped')
    expect(outcome.is).toBe('failed')
  })
})

describe('a printer saved without an id, and what names itself on the connection open at the press', () => {
  const ENTRY = { name: 'Hazel', apiUrl: HERE }
  /** The connection says it is `id`, called `name`; the address, asked by a request, says `there`. */
  const pressed = async (id: string, name: string, others: object[] = [], entry: object = ENTRY, there: Who = NOBODY) => {
    socket.connection = { readyState: 1 }
    page.stop.mockImplementation(() => later(50, { result: 'ok' }))
    page.said.mockResolvedValue({ endpoint_id: id, name })
    askWhoTheSocketIs(HERE)
    await run(1)
    ways = [request()]
    answers = [[20, there]]
    const outcome = press({ id: null, ...onPage([entry, ...others]) })
    const seen = await phases()
    expect(page.stop).toHaveBeenCalledOnce()
    return { seen, is: outcome.is }
  }

  it.each([
    ['the entry\'s own name', 'Hazel', ENTRY],
    ['no name', '', ENTRY],
    ['a name every printer has', 'Muon M1', ENTRY],
    ['any name, where the entry has none of its own', 'Oak', { name: 'Muon3D', apiUrl: HERE }],
    ['any name, where the entry still has the app\'s own', 'Oak', { name: 'fluidd', apiUrl: HERE }],
    ['any name, where the entry goes by its address', 'Oak', { name: 'hazel.local', apiUrl: HERE }]
  ])('it calls itself by %s: stopped, as ever', async (_, name, entry) => {
    expect((await pressed('birch', name, [], entry)).is).toBe('stopped')
  })

  it.each([
    ['with an id that nobody has', 'birch'],
    ['with no id at all', '']
  ])('it called itself by another real name when it opened, %s: it gets the stop, and is not called stopped, not for a moment', async (_, id) => {
    const { seen, is } = await pressed(id, 'Birch')
    expect(seen).not.toContain('stopped')
    expect(is).toBe('failed')
    expect(stopState).toMatchObject({ why: 'unproven', answersAs: 'Birch' })
  })

  it('what it said when it opened is held against the printers saved at the press, not at the time it was asked', async () => {
    const nameless = { name: 'Muon3D', apiUrl: HERE }
    socket.connection = { readyState: 1 }
    page.stop.mockResolvedValue({ result: 'ok' })
    page.said.mockResolvedValue({ endpoint_id: 'birch', name: 'Birch' })
    const saved: object[] = [nameless]
    askWhoTheSocketIs(HERE)
    await run(1000)
    // Only now is that one saved.
    saved.push({ name: 'Birch', apiUrl: 'http://birch.local', endpointId: 'birch' })
    ways = [request()]
    const outcome = press({ id: null, ...onPage(saved) })
    expect(await phases()).not.toContain('stopped')
    expect(outcome.is).toBe('failed')
    expect(page.stop).toHaveBeenCalledOnce()
  })

  it.each<[string, Who]>([
    ['with that same id', { who: 'other', name: 'Birch', id: 'birch' }],
    ['with no id', { who: 'unknown', name: 'Birch' }]
  ])('the address calls itself by another real name, %s, before the answer: not called stopped', async (_, there) => {
    expect((await pressed('birch', 'Hazel', [], ENTRY, there)).seen).not.toContain('stopped')
  })

  it('and after it: taken back', async () => {
    socket.connection = { readyState: 1 }
    page.stop.mockResolvedValue({ result: 'ok' })
    ways = [request()]
    answers = [[60, { who: 'other', name: 'Birch', id: 'birch' }]]
    press({ id: null, ...onPage([ENTRY, { name: 'Oak', apiUrl: 'http://oak.local', endpointId: 'oak' }]) })
    expect(await phases()).toEqual(['sending', 'stopped', 'failed'])
  })

  it.each([
    ['by the same name', 'Hazel'],
    ['by no name', '']
  ])('another saved entry holds its id, %s: it gets the stop, and is not called stopped', async (_, name) => {
    expect((await pressed('birch', name, [{ name, apiUrl: 'http://birch.local', endpointId: 'birch' }])).seen).not.toContain('stopped')
  })

  it('the same for the entry\'s own key, where another saved entry holds it', async () => {
    answers = [[10, THIS]]
    ways = [request([20, 'stopped'])]
    const alone = press({ id: null, alsoBy: 'birch', alsoOwn: true, ...onPage([ENTRY]) })
    await run(CANCEL_AFTER_MS)
    const shared = press({ id: null, alsoBy: 'birch', alsoOwn: true, ...onPage([ENTRY, { name: 'Hazel', apiUrl: 'http://birch.local', endpointId: 'birch' }]) })
    await run(CANCEL_AFTER_MS)
    expect([alone.is, shared.is]).toEqual(['stopped', 'failed'])
  })

  it('two entries without an id at one address: the name of the one that was pressed counts', async () => {
    const garage = { name: 'Garage', apiUrl: HERE }
    ways = [request()]
    answers = [[0, NOBODY]]
    const outcome = press({ id: null, name: 'Garage', entry: garage, ...onPage([ENTRY, garage]) })
    await run(100)
    opensAgain([0, 'hazel'])
    expect(await phases()).not.toContain('stopped')
    expect(outcome.is).toBe('failed')
  })
})

describe('a name that comes without an id (KAN-14344)', () => {
  const HAZEL = { name: 'Hazel', apiUrl: HERE, endpointId: 'hazel' }
  const called = (name: string): Who => ({ who: 'unknown', name })
  /** The stop's own connection, where the printer gives its name and no id. */
  const nameless = (ms: number, name: string): StopWay => ({ address: HERE, line: true, send: async (_signal, report) => { await later(ms, null); report?.named?.(HERE, null, name); report?.over?.(); return 'lost' } })

  it.each([
    ['before this one answers', 10, ['sending', 'failed']],
    ['after it: taken back', 60, ['sending', 'stopped', 'failed']]
  ])('another real name at a printer\'s address, %s: no "Stopped" that stands', async (_, ms, seen) => {
    savedHere = [HAZEL]
    ways = [own(30, 'hazel'), nameless(ms, 'Oak')]
    answers = [[500, NOBODY]]
    press()
    expect(await phases()).toEqual(seen)
    expect(stopState).toMatchObject({ why: 'unproven', socketOther: true, stranger: true })
  })

  it.each([
    ['by the request beside the stop', [[10, called('Oak')]], ['sending', 'failed']],
    ['when it is asked once more', [[10, NOBODY], [20, called('Oak')]], ['sending', 'stopped', 'failed']]
  ] as Array<[string, Array<[number, Who]>, string[]]>)('the same %s', async (_, each, seen) => {
    savedHere = [HAZEL]
    ways = [request(), own(30, 'hazel')]
    answers = each
    press()
    expect(await phases()).toEqual(seen)
  })

  it.each([
    ['its own', 'hazel ', [HAZEL]],
    ['one every printer has', 'Klipper', [HAZEL]],
    ['an address', '192.168.1.20', [HAZEL]],
    ['any, where its own is not known', 'Oak', [{ ...HAZEL, name: 'fluidd' }]]
  ])('%s says nothing against it: stopped, as ever', async (_, name, list) => {
    savedHere = list
    ways = [own(30, 'hazel'), nameless(10, name)]
    answers = [[500, NOBODY]]
    const outcome = press()
    await run(CANCEL_AFTER_MS)
    expect(outcome.is).toBe('stopped')
    expect(stopState.phase).toBe('stopped')
  })

  it('with its own id the name does not count: an id says who it is', async () => {
    savedHere = [HAZEL]
    ways = [own(30, 'hazel', 'Oak')]
    answers = [[10, THIS]]
    const outcome = press()
    await run(CANCEL_AFTER_MS)
    expect(outcome.is).toBe('stopped')
  })

  it.each([
    ['before the answer', 10, ['sending', 'failed']],
    ['after it: taken back', 60, ['sending', 'stopped', 'failed']]
  ])('a printer saved without an id or a name of its own: another saved printer\'s real name there, %s', async (_, ms, seen) => {
    const entry = { name: 'fluidd', apiUrl: HERE }
    savedHere = [entry, { name: 'Oak', apiUrl: 'http://oak.local' }]
    socket.connection = { readyState: 1 }
    page.stop.mockImplementation(() => later(30, { result: 'ok' }))
    ways = [nameless(ms, 'Oak')]
    press({ id: null, name: 'the printer', entry, ...onPage([entry]) })
    expect(await phases()).toEqual(seen)
  })
})

describe('an id that was only heard at the address before the press (KAN-14344)', () => {
  it('its printer gets the stop at once by its own ways, as before, and is said to have stopped: this one is not confirmed', async () => {
    const left: number[] = []
    lateWays = [request([10, 'lost']), { send: () => { left.push(Date.now() - began); return later(20, 'stopped' as const) } }]
    answers = [[5, THIS]]
    const outcome = press({ id: 'learned', heard: true, name: 'Garage' })
    expect(left).toEqual([0])
    expect(await phases()).toEqual(['sending', 'failed'])
    expect(outcome.is).toBe('failed')
    expect(left).toEqual([0])
    expect(stopState).toMatchObject({ why: 'unproven', printerName: 'Garage', learnedStopped: 'Rowan' })
  })

  it('nor is what that printer says over a connection by its own key a word of this one', async () => {
    connectedId = 'learned'
    socket.connection = { readyState: 1 }
    page.stop.mockImplementation(() => later(30, { result: 'ok' }))
    const store = { state: { config: { apiUrl: MANAGED_API_URL, instances: [] } }, getters: {} }
    const outcome = press({ id: 'learned', heard: true, name: 'Garage', store })
    expect(page.stop).toHaveBeenCalledTimes(1)
    expect(await phases()).toEqual(['sending', 'failed'])
    expect(outcome.is).toBe('failed')
    expect(stopState).toMatchObject({ why: 'unproven', printerName: 'Garage', learnedStopped: 'Rowan' })
  })

  it('a press for that printer confirms at the address: no word of this one', async () => {
    lateWays = [request([10, 'stopped'])]
    answers = [[20, THIS]]
    const first = press({ id: 'learned', heard: true, name: 'Garage' })
    const second = press({ id: 'learned', name: 'Rowan' })
    await run(CANCEL_AFTER_MS)
    expect([first.is, second.is]).toEqual(['failed', 'stopped'])
  })

  it('and a connection made during the press that says it is that one confirms nothing either', async () => {
    let late: string | null = null
    ways = [request()]
    answers = [[0, NOBODY]]
    const outcome = press({ id: null, name: 'Garage', lateId: () => late, ...onPage([{ name: 'Garage', apiUrl: HERE }]) })
    await run(100)
    late = 'learned'
    await run(150)
    opensAgain([0, 'learned'], '')
    expect(await phases()).not.toContain('stopped')
    expect(outcome.is).toBe('failed')
  })
})

describe('a press that is not confirmed goes on trying', () => {
  /** Where each stop went, and when. */
  let left: Array<[string, number]>
  const noting = (name: string, way: StopWay): StopWay => ({ ...way, send: (signal, report) => { left.push([name, Date.now() - began]); report?.sent(); return way.send(signal, report) } })
  beforeEach(() => { left = [] })

  it.each<[string, Array<[number, StopAnswer]>, number]>([
    ['once a request sent again was taken by it', [[50, 'lost'], [10, 'stopped']], 2],
    ['also where that request was lost', [[50, 'lost'], [10, 'lost']], 2]
  ])('an address that says it is another printer gets nothing more, %s', async (_, each, times) => {
    ways = [noting('address', request(...each)), noting('its key', { send: () => later(10, 'lost' as const) })]
    answers = [[20, THIS], [30, OAK]]
    press()
    await run(CANCEL_AFTER_MS)
    expect(left.filter(([to]) => to === 'address')).toHaveLength(times)
    expect(left.filter(([to]) => to === 'its key').length).toBeGreaterThan(times)
  })

  it.each([['is answered at once', 0], ['is never answered', 100_000]])('and no try waits for the question of who took the one before, whether that %s', async (_, takes) => {
    ways = [noting('address', request([10, 'lost'], [10, 'stopped']))]
    answers = [[20, THIS], [takes, NOBODY]]
    press()
    await run(1000)
    expect(left.map(([, at]) => at)).toEqual([0, 310, 920])
    expect(stopState.phase).not.toBe('stopped')
  })

  it('only the ways it had at the press, and each of them at once', async () => {
    const asked = vi.fn(() => [noting('address', request([10, 'stopped'])), noting('its key', { send: () => later(10, 'lost' as const) })])
    useStopRoutes({ connected: () => ({ id: 'hazel' }), pagePrinter: () => undefined, knows: () => true, whoIsAt: async () => NOBODY, ways: asked })
    press()
    expect(left).toEqual([['address', 0], ['its key', 0]])
    await run(CANCEL_AFTER_MS)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven' })
    expect(asked).toHaveBeenCalledOnce()
    expect(new Set(left.map(([to]) => to))).toEqual(new Set(['address', 'its key']))
    // One at a time on each way: what it repeats takes no second place of another printer's stop.
    const times = left.filter(([to]) => to === 'address').map(([, at]) => at)
    expect(times.every((at, i) => !i || at - times[i - 1] >= 300)).toBe(true)
  })
})

describe('only the id of the press confirms', () => {
  /** A press that has no id, and learns one after `ms`. */
  const learns = (ms: number, over: Partial<StopTarget> = {}) => {
    let late: string | null = null
    setTimeout(() => { late = 'learned' }, ms)
    return press({ id: null, name: 'Garage', lateId: () => late, ...over })
  }

  it('one learned during it opens that printer\'s own ways, which stop that printer: said of it, and this one is not confirmed', async () => {
    ways = [request()]
    lateWays = [byKey(50)]
    const outcome = learns(200)
    expect(await phases()).toEqual(['sending', 'failed'])
    expect(outcome.is).toBe('failed')
    expect(stopState).toMatchObject({ why: 'unproven', printerName: 'Garage', learnedStopped: 'Rowan' })
  })

  it('that printer gets nothing more then, and the address goes on being tried', async () => {
    const sent: string[] = []
    const noted = (name: string, way: StopWay): StopWay => ({ ...way, send: (signal, report) => { if (!signal.aborted) sent.push(name); return way.send(signal, report) } })
    ways = [noted('address', request([10, 'lost']))]
    lateWays = [noted('its key', byKey(50)), noted('another way of it', { send: () => later(10, 'lost' as const) })]
    learns(200)
    await run(320)
    expect(stopState.learnedStopped).toBe('Rowan')
    const before = sent.length
    await run(CANCEL_AFTER_MS)
    expect(sent.filter(n => n === 'its key')).toHaveLength(1)
    expect(sent.slice(before).every(n => n === 'address')).toBe(true)
    expect(sent.length).toBeGreaterThan(before + 2)
  })

  it('another press stops that printer: its ways end here too, and the address gets nothing more either, as ever', async () => {
    const sent: string[] = []
    ways = [{ address: HERE, send: signal => { if (!signal.aborted) sent.push('address'); return later(10, 'lost' as const) } }]
    lateWays = [{ send: signal => { if (!signal.aborted) sent.push('its key'); return later(10, 'lost' as const) } }]
    learns(200)
    await run(350)
    expect(sent).toContain('its key')
    ways = [request([10, 'stopped'])]
    lateWays = [byKey(10)]
    const second = press({ id: 'learned', name: 'Rowan' })
    await run(50)
    expect(second.is).toBe('stopped')
    const before = sent.length
    await run(CANCEL_AFTER_MS)
    expect(sent).toHaveLength(before)
  })

  it('it is said by that printer\'s name only where that tells the two apart', async () => {
    ways = [request()]
    lateWays = [byKey(50)]
    learns(200, { name: 'Rowan' })
    await run(1000)
    expect(stopState).toMatchObject({ phase: 'failed', learnedStopped: '' })
  })

  it('another press for the learned one is confirmed at the address: no word of this one', async () => {
    let late: string | null = null
    ways = [request([50, 'lost'], [10, 'stopped'])]
    answers = [[20, THIS]]
    const first = press({ id: null, name: 'Garage', lateId: () => late })
    late = 'hazel'
    const second = press()
    await run(CANCEL_AFTER_MS)
    expect(second.is).toBe('stopped')
    expect(first.is).toBe('failed')
  })

  it('nor is it where the address itself has named that one during the press', async () => {
    ways = [own(30, 'hazel')]
    const first = press({ id: null, name: 'Garage' })
    const second = press()
    await run(CANCEL_AFTER_MS)
    expect(second.is).toBe('stopped')
    expect(first.is).toBe('failed')
  })
})

it('the word that waits for a kept key\'s printer keeps its address: two printers there, and it is no "Stopped"', async () => {
  socket.connection = { readyState: 1 }
  page.stop.mockResolvedValue({ result: 'ok' })
  const met: StopWay = { also: true, send: (_signal: AbortSignal, report?: StopReport) => { report?.sent(); return later(300, 'stopped' as const) } }
  const two: StopWay = { address: HERE, line: true, send: async (_signal, report) => { report?.named?.(HERE, 'oak', 'Oak'); await later(50, null); report?.named?.(HERE, 'elm', 'Elm'); report?.over?.(); return 'lost' } }
  ways = [met, two]
  answers = [[0, NOBODY]]
  press({ id: null, alsoBy: 'rowan', ...onPage() })
  expect(await phases()).not.toContain('stopped')
})

describe('every stop of a way hangs for the whole press', () => {
  it('a try goes at every usual time until the press ends, never more than three open, none waits: the oldest is ended', async () => {
    // The address is asked first, so the press lasts ten seconds: long enough for a fourth try (0, 2300, 4900, 8100 ms).
    useStopRoutes({
      connected: () => ({ id: connectedId }),
      pagePrinter: () => undefined,
      knows: id => known.includes(id),
      nameOf: id => NAMES[id] ?? null,
      saved: () => savedHere,
      anotherLastAt: () => true,
      whoIsAt: () => never(),
      ways: () => ways
    })
    const sent: Array<{ at: number, signal: AbortSignal }> = []
    ways = [{
      address: HERE,
      send: (signal, report) => {
        // Only a send that has left is ended for a newer one.
        report?.sent()
        sent.push({ at: Date.now() - began, signal })
        return new Promise<StopAnswer>(resolve => signal.addEventListener('abort', () => resolve('lost'), { once: true }))
      }
    }]
    press()
    await run(ASKS_FOR_MS - 100)
    expect(sent.map(s => s.at)).toEqual([0, 2300, 4900, 8100])
    expect(sent.map(s => s.signal.aborted)).toEqual([true, false, false, false])
  })
})

describe('a send still on its way out, and holds looked at again', () => {
  it('a way whose every send takes 9 s to leave, in a press of 10 s: the first one still leaves, and none is ended before it has', async () => {
    // The address is asked first, so the press lasts ten seconds.
    useStopRoutes({
      connected: () => ({ id: connectedId }),
      pagePrinter: () => undefined,
      knows: id => known.includes(id),
      nameOf: id => NAMES[id] ?? null,
      saved: () => savedHere,
      anotherLastAt: () => true,
      whoIsAt: () => never(),
      ways: () => ways
    })
    const left: number[] = []
    const ended: number[] = []
    let n = 0
    ways = [{
      open: true,
      send: async (signal, report) => {
        const mine = n++
        signal.addEventListener('abort', () => ended.push(mine), { once: true })
        await later(9000, null)
        if (signal.aborted) return 'lost'
        report?.sent()
        left.push(mine)
        return never()
      }
    }]
    press()
    await run(9500)
    expect(left).toEqual([0])
    expect(ended).toEqual([])
  })

  it('"not this printer": a retry whose question takes its time still sends that one try, though another printer is named there meanwhile', async () => {
    const sentAt: number[] = []
    const first: StopWay = {
      address: HERE,
      send: () => { sentAt.push(Date.now() - began); return sentAt.length === 1 ? later(1500, 'lost' as const) : never() }
    }
    // Every question after the first is answered by hand, once the other way has spoken.
    let answer: (found: Who) => void = () => {}
    const held = new Promise<Who>(resolve => { answer = resolve })
    let asked = 0
    useStopRoutes({
      connected: () => ({ id: connectedId }),
      pagePrinter: () => undefined,
      knows: id => known.includes(id),
      nameOf: id => NAMES[id] ?? null,
      saved: () => savedHere,
      whoIsAt: () => asked++ ? held : later(20, NOBODY),
      // The stop's own connection says Oak at 2 s, while the retry's question (from 1.8 s) is still open.
      ways: () => [first, own(2000, 'oak')]
    })
    press({ id: null, notSame: ['oak'] })
    await run(2500)
    expect(stopState.socketOther).toBe(true)
    expect(sentAt).toHaveLength(1)
    answer(NOBODY)
    await run(CANCEL_AFTER_MS - 2500)
    // As the live release: nothing is looked at again between the question's answer and the send. No try after that one.
    expect(sentAt).toHaveLength(2)
    expect(sentAt[1]).toBeGreaterThan(2000)
  })
})
