/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 *
 * KAN-9628: the emergency stop on the WebTransport route.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { dismissStop, sendStop, stopState, useStopRoutes } from '../emergency-stop'
import { forgetStopGaps, stopRoutes } from '../stop-ways'
import { forgetLanMemory, holdLanSession, lanJustFailed } from '@/services/muon-cloud/wt-route'
import * as iroh from '@/services/muon-cloud/iroh'
import * as muon from '@/services/muon-cloud/state'
import { cloudApi, storeRefreshToken, storeToken } from '@/services/muon-cloud/api'
import { announceAccount, SIGNED_OUT } from '@/services/muon-cloud/account-events'
import * as link from '@/services/muon-ble/link'
import { SocketActions } from '@/api/socketActions'
import Vue from 'vue'
import { discoveryState, invalidateCloudNearby, LAST_LISTED_MOST, refreshCloudNearby } from '@/services/muon-cloud/discovery'
import { localSession } from '@/services/muon-cloud/local-session'
import { WT_API_URL } from '@/services/muon-cloud/origin'
import store from '@/store'
import { WebTransportPrinterTransport } from '@/services/managed-transport/webTransport'
import { nothingAnswers } from '../../../../tests/unit/nothing-answers'

// Nothing on a network answers here unless a test says so (KAN-13965).
nothingAnswers()

const stopped = () => new Response('{"result":"ok"}', { status: 200 })
const session = () => ({ closed: false, close: vi.fn(), openWebSocket: vi.fn(), fetch: vi.fn(async () => stopped()) })

/** A printer as the service's nearby list names it. */
const row = (addr: string, id = 'p1') => ({ printer_id: id, name: 'Elm', model: 'M1', linked: false, local_addrs: [addr], wt: { port: 7128, cert_hashes: ['abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG='] } })
let listSays: Array<ReturnType<typeof row>> | null = null
/** What that list says from now on; null: the service does not answer. */
const listAnswers = (rows: typeof listSays) => {
  listSays = rows
  if (vi.isMockFunction(cloudApi.nearby)) return
  vi.spyOn(cloudApi, 'nearby6').mockResolvedValue(null)
  vi.spyOn(cloudApi, 'nearby').mockImplementation(async () => {
    if (!listSays) throw new TypeError('Failed to fetch')
    return { printers: listSays } as never
  })
}
/** The page has read it. */
const listRead = (rows: Array<ReturnType<typeof row>>) => {
  listAnswers(rows)
  return refreshCloudNearby()
}

beforeEach(() => {
  forgetLanMemory()
  forgetStopGaps()
  Object.assign(window, { WebTransport: class {} })
  discoveryState.cloud = []
  discoveryState.lastListed = []
  useStopRoutes(stopRoutes)
})
afterEach(() => {
  holdLanSession(null)
  delete (window as any).WebTransport
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('the emergency stop', () => {
  it('goes over the session Control holds', async () => {
    const held = session()
    holdLanSession('p1', held as never)
    expect(await sendStop({ id: 'p1', apiUrl: '', name: 'Elm', store: null })).toBe('stopped')
    expect(held.fetch).toHaveBeenCalledWith('/printer/emergency_stop', expect.objectContaining({ method: 'POST' }), undefined, expect.any(Function))
  })

  it('still knows the printer by the session it holds, with nothing else left to say which', () => {
    holdLanSession('p1', session() as never)
    store.state.config.apiUrl = WT_API_URL
    localSession.instance = null
    expect(stopRoutes.connected().id).toBe('p1')
    store.state.config.apiUrl = ''
  })

  it('raises no local network prompt: it dials nothing while the browser would ask', async () => {
    vi.stubGlobal('navigator', { permissions: { query: async () => ({ state: 'prompt' }) } })
    const dial = vi.spyOn(iroh, 'dialWebTransport').mockResolvedValue(session() as never)
    vi.spyOn(iroh, 'webTransportAvailable').mockResolvedValue(true)
    discoveryState.cloud = [{ printerId: 'p1', name: 'Elm', model: 'M1', linked: false, localAddrs: ['192.168.1.20'], wt: { port: 7128, cert_hashes: ['abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG='] } }] as never
    await sendStop({ id: 'p1', apiUrl: '', name: 'Elm', store: null })
    expect(dial).not.toHaveBeenCalled()
  }, 20000)
})

describe('the stop\u2019s own path (KAN-12853)', () => {
  const PATH = 'https://192.168.1.20:7128/muon/wt/1'
  const run = async (stopPath: 'knows' | 'unknown' | 'hangs', ordinary: 'open' | 'full') => {
    vi.stubGlobal('navigator', { permissions: { query: async () => ({ state: 'granted' }) } })
    const got: string[] = []
    const answering = (url: string) => ({ ...session(), fetch: vi.fn(async (path: string) => { got.push(`${url} ${path}`); return stopped() }) })
    const dial = vi.spyOn(iroh, 'dialWebTransport').mockImplementation((async (url: string) => {
      if (url.endsWith('/stop')) {
        if (stopPath === 'unknown') throw new Error('wt: handshake')
        if (stopPath === 'hangs') await new Promise(() => {})
      } else if (ordinary === 'full') throw new Error('wt: handshake')
      return answering(url)
    }) as never)
    vi.spyOn(iroh, 'webTransportAvailable').mockResolvedValue(true)
    discoveryState.cloud = [{ printerId: 'p1', name: 'Elm', model: 'M1', linked: false, localAddrs: ['192.168.1.20'], wt: { port: 7128, cert_hashes: ['abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG='] } }] as never
    const outcome = await sendStop({ id: 'p1', apiUrl: '', name: 'Elm', store: null })
    return { outcome, got, dialled: dial.mock.calls.map(c => c[0]) }
  }

  it('is dialled beside the ordinary one', async () => {
    const { outcome, got, dialled } = await run('knows', 'open')
    expect(outcome).toBe('stopped')
    expect(dialled).toEqual(expect.arrayContaining([`${PATH}/stop`, PATH]))
    expect(got).toContain(`${PATH}/stop /printer/emergency_stop`)
  })

  it.each(['unknown', 'hangs'] as const)('costs no time where the printer\u2019s answer to it is: %s', async stopPath => {
    const started = Date.now()
    const { outcome, got } = await run(stopPath, 'open')
    expect(outcome).toBe('stopped')
    expect(got).toContain(`${PATH} /printer/emergency_stop`)
    expect(Date.now() - started).toBeLessThan(1000)
    expect(lanJustFailed('p1')).toBe(false)
  })

  it('carries the stop when the ordinary places are full', async () => {
    const { outcome, got } = await run('knows', 'full')
    expect(outcome).toBe('stopped')
    expect(got).toContain(`${PATH}/stop /printer/emergency_stop`)
  })
})

describe('what one press asks of the printer (KAN-12853)', () => {
  const press = async (addresses: string[], behave: 'refuse' | 'hang') => {
    vi.useFakeTimers()
    vi.stubGlobal('navigator', { permissions: { query: async () => ({ state: 'granted' }) } })
    const dialled: string[] = []
    const pending = new Map<string, number>()
    let most = 0
    vi.spyOn(iroh, 'dialWebTransport').mockImplementation((async (url: string) => {
      dialled.push(url)
      const addr = new URL(url).hostname
      pending.set(addr, (pending.get(addr) ?? 0) + 1)
      most = Math.max(most, pending.get(addr)!)
      if (behave === 'hang') await new Promise(() => {})
      pending.set(addr, pending.get(addr)! - 1)
      throw new Error('wt: handshake')
    }) as never)
    vi.spyOn(iroh, 'webTransportAvailable').mockResolvedValue(true)
    discoveryState.cloud = [{ printerId: 'p1', name: 'Elm', model: 'M1', linked: false, localAddrs: addresses, wt: { port: 7128, cert_hashes: ['abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG='] } }] as never
    const outcome = sendStop({ id: 'p1', apiUrl: '', name: 'Elm', store: null })
    await vi.advanceTimersByTimeAsync(20)
    const first = [...dialled]
    await vi.advanceTimersByTimeAsync(10_000)
    await outcome
    vi.useRealTimers()
    const per = addresses.map(a => dialled.filter(u => new URL(u).hostname === a).length)
    return { first, per, total: dialled.length, most }
  }

  it.each([[1], [2], [3]])('with every dial refused and %i address(es): spaced tries, within the limits', async n => {
    const addresses = ['192.168.1.20', '192.168.1.21', '192.168.1.22'].slice(0, n)
    const { first, per, total } = await press(addresses, 'refuse')
    expect(first.filter(u => u.endsWith('/stop'))).toHaveLength(n)
    expect(first).toHaveLength(2 * n)
    for (const count of per) expect(count).toBeLessThanOrEqual(8)
    expect(total).toBeLessThanOrEqual(16)
  })

  /** Every dial by the printer's key meets another printer at its saved address; `there`: who that address says it is. */
  const meetsAnother = async (there: string | null, extra: Array<Record<string, unknown>> = []) => {
    vi.useFakeTimers()
    vi.stubGlobal('navigator', { permissions: { query: async () => ({ state: 'granted' }) } })
    vi.stubGlobal('fetch', vi.fn(async (url: unknown) => {
      if (there && String(url) === 'http://192.168.1.20/server/muon/identity') return new Response(JSON.stringify({ result: { endpoint_id: there } }))
      throw new TypeError('Failed to fetch')
    }))
    const dial = vi.spyOn(iroh, 'dialWebTransport').mockRejectedValue(new Error('wt: wrong printer'))
    vi.spyOn(iroh, 'webTransportAvailable').mockResolvedValue(true)
    discoveryState.cloud = [{ printerId: 'p1', name: 'Elm', model: 'M1', linked: false, localAddrs: ['192.168.1.20'], wt: { port: 7128, cert_hashes: ['abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG='] } }] as never
    const saved = store.state.config.instances
    store.state.config.instances = [{ apiUrl: 'http://192.168.1.20', endpointId: 'p1', name: 'Elm' }, ...extra] as never
    try {
      const outcome = sendStop({ id: 'p1', apiUrl: '', name: 'Elm', store: null })
      await vi.advanceTimersByTimeAsync(10_000)
      await outcome
      const plain = vi.mocked(fetch).mock.calls.filter(call => String(call[0]) === 'http://192.168.1.20/printer/emergency_stop')
      return { dials: dial.mock.calls.length, plain: plain.length }
    } finally {
      store.state.config.instances = saved
      vi.useRealTimers()
    }
  }

  it('where the dial meets a printer that does not say who it is, that address is not dialled again, and the plain stop still goes there', async () => {
    const { dials, plain } = await meetsAnother(null)
    // Once on each of the two paths.
    expect(dials).toBe(2)
    expect(plain).toBeGreaterThan(0)
  })

  it('where the dial meets a printer saved here as another one, named at that address: no plain stop goes there', async () => {
    const { dials, plain } = await meetsAnother('oak', [{ apiUrl: 'http://192.168.1.30', endpointId: 'oak', name: 'Oak' }])
    expect(dials).toBe(2)
    expect(plain).toBe(0)
  })

  /**
   * Presses twice within 10 s, with every dial refused by `error`, and counts the dials on each path, over both presses. The
   * service answers nobody any more: the first press's look at the nearby list leaves it empty.
   */
  const twice = async (error: Error) => {
    vi.useFakeTimers()
    vi.stubGlobal('navigator', { permissions: { query: async () => ({ state: 'granted' }) } })
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
    const dial = vi.spyOn(iroh, 'dialWebTransport').mockRejectedValue(error)
    vi.spyOn(iroh, 'webTransportAvailable').mockResolvedValue(true)
    await listRead([row('192.168.1.20')])
    listAnswers(null)
    const count = () => {
      const stop = dial.mock.calls.filter(c => String(c[0]).endsWith('/stop')).length
      return { stop, ordinary: dial.mock.calls.length - stop }
    }
    const press = () => sendStop({ id: 'p1', apiUrl: '', name: 'Elm', store: null })
    press()
    await vi.advanceTimersByTimeAsync(7_000)
    const first = count()
    press()
    await vi.advanceTimersByTimeAsync(20)
    const atOnce = count()
    await vi.advanceTimersByTimeAsync(1_980)
    const second = count()
    vi.useRealTimers()
    return { first, atOnce, second }
  }

  it('a plain refusal starts no wait: both paths are tried again, and on the next press', async () => {
    const { first, atOnce, second } = await twice(new Error('wt: refused'))
    expect(first.stop).toBeGreaterThan(1)
    expect(first.ordinary).toBeGreaterThan(1)
    // The next press dials at once, and again (KAN-14048).
    expect(atOnce).toEqual({ stop: first.stop + 1, ordinary: first.ordinary + 1 })
    expect(second.stop).toBeGreaterThan(atOnce.stop)
    expect(second.stop).toBeGreaterThan(first.stop)
    expect(second.ordinary).toBeGreaterThan(first.ordinary)
  })

  it('a refusal that names an unknown key holds only the ordinary path, at that address, for the rest of that press: the next press dials it afresh', async () => {
    const { first, atOnce, second } = await twice(Object.assign(new Error('wt: refused'), { kind: 'refused', code: 0x040a }))
    expect(first.ordinary).toBe(1)
    expect(first.stop).toBeGreaterThan(1)
    expect(atOnce.stop).toBe(first.stop + 1)
    expect(atOnce.ordinary).toBe(2)
    expect(second.stop).toBeGreaterThan(atOnce.stop)
    expect(second.ordinary).toBe(2)
    expect(second.stop).toBeGreaterThan(first.stop)
  })

  describe('what the nearby list last said of the printer (KAN-14122)', () => {
    const paths = (addr: string) => [`https://${addr}:7128/muon/wt/1`, `https://${addr}:7128/muon/wt/1/stop`]
    /** What a new press has dialled 20 ms later. It then runs to its end. */
    const dialledAtOnce = async () => {
      const dial = vi.mocked(iroh.dialWebTransport)
      dial.mockClear()
      sendStop({ id: 'p1', apiUrl: '', name: 'Elm', store: null })
      await vi.advanceTimersByTimeAsync(20)
      const atOnce = dial.mock.calls.map(c => String(c[0])).sort()
      await vi.advanceTimersByTimeAsync(7_000)
      return atOnce
    }

    beforeEach(() => {
      vi.useFakeTimers()
      vi.stubGlobal('navigator', { permissions: { query: async () => ({ state: 'granted' }) } })
      vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
      vi.spyOn(iroh, 'dialWebTransport').mockRejectedValue(new Error('wt: refused'))
      vi.spyOn(iroh, 'webTransportAvailable').mockResolvedValue(true)
    })
    afterEach(() => { vi.useRealTimers() })

    it('KAN-14122: a further press dials at once, as the one before it did, though the nearby list could not be read again', async () => {
      await listRead([row('192.168.1.20')])
      listAnswers(null)
      expect(await dialledAtOnce()).toEqual(paths('192.168.1.20'))
      expect(discoveryState.cloud).toEqual([])
      expect(await dialledAtOnce()).toEqual(paths('192.168.1.20'))
    })

    it('stays a way for each press when a list that was read no longer names it', async () => {
      await listRead([row('192.168.1.20')])
      await listRead([row('192.168.1.30', 'p2')])
      expect(discoveryState.cloud.map(p => p.printerId)).toEqual(['p2'])
      expect(await dialledAtOnce()).toEqual(paths('192.168.1.20'))
      expect(await dialledAtOnce()).toEqual(paths('192.168.1.20'))
    })

    it('is replaced whole by a newer entry', async () => {
      await listRead([row('192.168.1.20')])
      await listRead([row('192.168.1.21')])
      await listRead([])
      expect(await dialledAtOnce()).toEqual(paths('192.168.1.21'))
    })

    it.each([['network', invalidateCloudNearby], ['account', () => announceAccount(SIGNED_OUT)]])('ends with the %s', async (_, end) => {
      await listRead([row('192.168.1.20')])
      listAnswers(null)
      end()
      expect(await dialledAtOnce()).toEqual([])
      expect(iroh.dialWebTransport).not.toHaveBeenCalled()
    })

    it('is kept for so many printers, the oldest going first', async () => {
      const others = (n: number) => Array.from({ length: n }, (_, i) => row('192.168.1.30', `other-${i}`))
      await listRead([row('192.168.1.20')])
      await listRead(others(LAST_LISTED_MOST - 1))
      expect(await dialledAtOnce()).toEqual(paths('192.168.1.20'))
      await listRead(others(LAST_LISTED_MOST))
      expect(discoveryState.lastListed).toHaveLength(LAST_LISTED_MOST)
      expect(await dialledAtOnce()).toEqual([])
    })
  })

  it('a 401 from the service, after its one renewal, ends the Muon3D way for the press', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
    const renew = vi.fn()
    // As the client does: it renews once, asks again, and only then gives the 401 out.
    const access = vi.spyOn(muon, 'accessForStop').mockImplementation(async () => {
      renew()
      throw Object.assign(new Error('unauthorised'), { status: 401 })
    })
    muon.cloudState.account = { id: 'me' } as never
    try {
      sendStop({ id: 'p1', apiUrl: '', name: 'Elm', store: null })
      await vi.advanceTimersByTimeAsync(7_000)
      expect(access).toHaveBeenCalledTimes(1)
      expect(renew).toHaveBeenCalledTimes(1)
    } finally {
      muon.cloudState.account = null as never
      vi.useRealTimers()
    }
  })

  it('a grant that names another printer: the stop is never called stopped by that way, and nothing goes there (KAN-14048)', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
    vi.spyOn(muon, 'accessForStop').mockResolvedValue({ relay_url: 'https://relay.test', printer_id: 'oak' } as never)
    // Whoever is dialled takes the stop.
    const post = vi.spyOn(iroh, 'postOnce').mockImplementation(async () => stopped())
    muon.cloudState.account = { id: 'me' } as never
    try {
      const outcome = sendStop({ id: 'p1', apiUrl: '', name: 'Elm', store: null })
      await vi.advanceTimersByTimeAsync(7_000)
      expect(await outcome).toBe('failed')
      expect(stopState).toMatchObject({ phase: 'failed', trying: false, nothingSent: true })
      expect(post).not.toHaveBeenCalled()
    } finally {
      muon.cloudState.account = null as never
      vi.useRealTimers()
    }
  })

  it('never has more than two dials pending on an address', async () => {
    expect((await press(['192.168.1.20'], 'hang')).most).toBe(2)
  })

  it('a fresh dial that hangs past 2 s, with the nearby list still naming the printer: no second one starts beside it, within one budget for the press', async () => {
    // The press reads the list again; it still names the printer, so a second send of that way would dial again.
    listAnswers([row('192.168.1.20')])
    const { total, most } = await press(['192.168.1.20'], 'hang')
    expect(most).toBe(2)
    expect(total).toBe(2)
  })
})

describe('a stop that was given up (KAN-12607)', () => {
  it('does not land when the network comes back, and the person was told it failed', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('navigator', { permissions: { query: async () => ({ state: 'granted' }) } })
    const reached: string[] = []
    let down = false
    const queued: Array<() => void> = []
    const relay = {
      closed: false,
      close: vi.fn(() => { relay.closed = true }),
      openWebSocket: vi.fn(),
      // As QUIC does: what could not be sent goes out when the path returns, unless its session was closed.
      fetch: vi.fn((path: string) => new Promise<Response>(resolve => {
        const deliver = () => { if (!relay.closed) { reached.push(path); resolve(stopped()) } }
        if (down) queued.push(deliver)
        else deliver()
      }))
    }
    const held = await WebTransportPrinterTransport.connect({ printerId: 'p1', target: { addrs: ['192.168.1.20'], port: 7128, certHashes: [] }, dial: async () => relay as never, urlFor: a => a, probe: false })
    holdLanSession('p1', held)
    down = true
    const outcome = sendStop({ id: 'p1', apiUrl: '', name: 'Elm', store: null })
    await vi.advanceTimersByTimeAsync(7_000)
    expect(await outcome).toBe('failed')
    await vi.advanceTimersByTimeAsync(3_000)
    down = false
    queued.forEach(deliver => deliver())
    await vi.advanceTimersByTimeAsync(5_000)
    expect(reached).toEqual([])
    held.close()
    vi.useRealTimers()
  })
})

describe('what the stop says it has sent (KAN-12607)', () => {
  const nearby = () => {
    vi.spyOn(iroh, 'webTransportAvailable').mockResolvedValue(true)
    discoveryState.cloud = [{ printerId: 'p1', name: 'Elm', model: 'M1', linked: false, localAddrs: ['192.168.1.20'], wt: { port: 7128, cert_hashes: ['abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG='] } }] as never
  }
  const press = () => {
    const report = { sent: vi.fn(), refused: vi.fn() }
    const abort = new AbortController()
    for (const way of stopRoutes.ways({ id: 'p1', apiUrl: '', name: 'Elm', store: null })) way.send(abort.signal, report).catch(() => {})
    return { report, abort }
  }

  it.each([['answers', true], ['does not answer', false]])('a session of its own: only once one is up (the printer %s)', async (_, up) => {
    nearby()
    const dialled = session()
    const dial = vi.spyOn(iroh, 'dialWebTransport')
    if (up) dial.mockResolvedValue(dialled as never)
    else dial.mockRejectedValue(new Error('wt: refused'))
    const { report, abort } = press()
    await vi.waitFor(() => expect(dial).toHaveBeenCalled())
    await new Promise(resolve => setTimeout(resolve, 20))
    abort.abort()
    expect(report.sent.mock.calls.length > 0).toBe(up)
  })

  it.each([
    ['denied', 0], ['granted', 1], ['prompt', 1]
  ])('to a plain address from this HTTPS page, with local network access %s', async (state, times) => {
    vi.stubGlobal('navigator', { userAgent: 'Chrome/150', permissions: { query: async () => ({ state }) } })
    const fetch = vi.fn(async () => { throw new TypeError('Failed to fetch') })
    vi.stubGlobal('fetch', fetch)
    const report = { sent: vi.fn(), refused: vi.fn() }
    const way = stopRoutes.ways({ id: null, apiUrl: 'http://192.168.1.20', name: 'Elm', store: null })[0]
    await way.send(new AbortController().signal, report).catch(() => {})
    await new Promise(resolve => setTimeout(resolve, 20))
    // It is tried all the same: only what is said about it differs.
    expect(fetch).toHaveBeenCalledOnce()
    expect(report.sent).toHaveBeenCalledTimes(times as number)
  })

  it('a browser with no local network access blocks it as mixed content: not sent', async () => {
    vi.stubGlobal('navigator', { userAgent: 'Version/18 Safari/605', permissions: { query: async () => { throw new TypeError('unknown name') } } })
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
    const report = { sent: vi.fn(), refused: vi.fn() }
    await stopRoutes.ways({ id: null, apiUrl: 'http://192.168.1.20', name: 'Elm', store: null })[0].send(new AbortController().signal, report).catch(() => {})
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(report.sent).not.toHaveBeenCalled()
  })

  it('its own sessions say "refused" only once none of their sends is unanswered', async () => {
    nearby()
    let n = 0
    vi.spyOn(iroh, 'dialWebTransport').mockImplementation(async () => {
      const first = n++ === 0
      return { ...session(), fetch: vi.fn(() => first ? new Promise<Response>(() => {}) : Promise.resolve(new Response('{}', { status: 403 }))) } as never
    })
    const { report, abort } = press()
    await vi.waitFor(() => expect(report.sent).toHaveBeenCalledTimes(2))
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(report.refused).not.toHaveBeenCalled()
    abort.abort()
  })
})

describe('which printer a fresh session is (KAN-13215)', () => {
  const HASH = 'abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG='
  const listed = (wt: object) => {
    vi.stubGlobal('navigator', { permissions: { query: async () => ({ state: 'granted' }) } })
    vi.spyOn(iroh, 'webTransportAvailable').mockResolvedValue(true)
    discoveryState.cloud = [{ printerId: 'p1', name: 'Elm', model: 'M1', linked: false, localAddrs: ['192.168.1.20'], wt }] as never
  }

  it('another printer at the old address gets no stop, and the other ways go as before', async () => {
    listed({ port: 7128, cert_hashes: [HASH] })
    // Not the pinned certificate, or not this printer's id: the dial itself fails.
    const dial = vi.spyOn(iroh, 'dialWebTransport').mockRejectedValue(new Error('wt: handshake'))
    // The open address says it is this printer when asked; everything else answers as a stop would.
    const fetched = vi.fn(async (...args: unknown[]) => String(args[0]) === 'https://elm.example/server/muon/identity' ? new Response('{"result":{"endpoint_id":"p1"}}') : stopped())
    vi.stubGlobal('fetch', fetched)
    expect(await sendStop({ id: 'p1', apiUrl: 'https://elm.example', name: 'Elm', store: null })).toBe('stopped')
    await vi.waitFor(() => expect(dial).toHaveBeenCalled())
    expect(dial.mock.calls.every(c => c[1][0] === HASH && c[2] === 'p1')).toBe(true)
    // The listed address is asked who it is and, unanswered, gets no stop either.
    expect((fetched.mock.calls as unknown[][]).map(c => String(c[0])).filter(u => u.endsWith('/emergency_stop'))).toEqual(['https://elm.example/printer/emergency_stop'])
  }, 20000)

  it.each([['an empty list', { port: 7128, cert_hashes: [] }], ['none at all', { port: 7128 }]])('with %s of pinned certificates, nothing is dialled', async (_name, wt) => {
    listed(wt)
    const dial = vi.spyOn(iroh, 'dialWebTransport').mockResolvedValue(session() as never)
    const abort = new AbortController()
    for (const way of stopRoutes.ways({ id: 'p1', apiUrl: '', name: 'Elm', store: null })) way.send(abort.signal).catch(() => {})
    await new Promise(resolve => setTimeout(resolve, 50))
    abort.abort()
    expect(dial).not.toHaveBeenCalled()
  })
})

describe('one renewal of the sign-in a press, through the real client (KAN-14048)', () => {
  /** One signed-in press where the grant says 401, with only the network stood in for. */
  const press = async (renewal: 'unreachable' | 'accepted') => {
    vi.useFakeTimers()
    // The lock between tabs would wait on a real channel.
    vi.stubGlobal('BroadcastChannel', undefined)
    vi.stubGlobal('navigator', { permissions: { query: async () => ({ state: 'granted' }) } })
    const calls = { grant: 0, renew: 0 }
    vi.stubGlobal('fetch', vi.fn(async (url: unknown) => {
      if (String(url).endsWith('/token')) {
        calls.renew += 1
        if (renewal === 'unreachable') throw new TypeError('Failed to fetch')
        return new Response(JSON.stringify({ access_token: `access-${calls.renew}`, refresh_token: `refresh-${calls.renew}` }))
      }
      if (String(url).endsWith('/v1/printers/p1/access')) {
        calls.grant += 1
        return new Response('{"error":"expired"}', { status: 401 })
      }
      throw new TypeError('Failed to fetch')
    }))
    vi.spyOn(iroh, 'browserEndpoint').mockResolvedValue({ endpointId: () => 'this-browser' } as never)
    storeToken('access-0')
    storeRefreshToken('refresh-0')
    muon.cloudState.account = { id: 'me' } as never
    muon.cloudState.endpointId = 'this-browser'
    muon.cloudState.config = { relay_url: 'https://relay.test' } as never
    try {
      sendStop({ id: 'p1', apiUrl: '', name: 'Elm', store: null })
      await vi.advanceTimersByTimeAsync(7_000)
    } finally {
      storeToken(null)
      storeRefreshToken(null)
      muon.cloudState.account = null as never
      muon.cloudState.endpointId = null
      muon.cloudState.config = null
      vi.useRealTimers()
    }
    return calls
  }

  it('a renewal that gets no answer is tried once, and the Muon3D way ends', async () => {
    expect(await press('unreachable')).toEqual({ grant: 1, renew: 1 })
  })

  it('a renewal that works, and a grant that still says 401: asked once more, and the way ends', async () => {
    expect(await press('accepted')).toEqual({ grant: 2, renew: 1 })
  })
})

describe('the stop\'s own renewal of the sign-in refused (KAN-14048)', () => {
  it('ends the session while the open connection, the address and the key ways go on, and loads no page', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('BroadcastChannel', undefined)
    vi.stubGlobal('navigator', { permissions: { query: async () => ({ state: 'granted' }) } })
    const at = 'https://elm.example'
    const sentTo: AbortSignal[] = []
    let grants = 0
    vi.stubGlobal('fetch', vi.fn(async (url: unknown, init?: RequestInit) => {
      // Refused a moment later, once the other ways are out.
      if (String(url).endsWith('/token')) return new Promise<Response>(resolve => setTimeout(() => resolve(new Response('{"error":"invalid_grant","reason":"revoked"}', { status: 400 })), 500))
      if (String(url).endsWith('/v1/printers/p1/access')) {
        grants += 1
        return new Response('{"error":"expired"}', { status: 401 })
      }
      if (String(url) === `${at}/printer/emergency_stop`) {
        sentTo.push(init!.signal as AbortSignal)
        return new Promise<Response>(() => {})
      }
      throw new TypeError('Failed to fetch')
    }))
    vi.spyOn(iroh, 'browserEndpoint').mockResolvedValue({ endpointId: () => 'this-browser' } as never)
    // The key ways: the session held, fresh dials by the pinned certificate, and Bluetooth.
    const held = { ...session(), fetch: vi.fn(() => new Promise<Response>(() => {})) }
    holdLanSession('p1', held as never)
    vi.spyOn(iroh, 'webTransportAvailable').mockResolvedValue(true)
    const dial = vi.spyOn(iroh, 'dialWebTransport').mockRejectedValue(new Error('wt: handshake'))
    discoveryState.cloud = [{ printerId: 'p1', name: 'Elm', model: 'M1', linked: true, localAddrs: ['192.168.1.20'], wt: { port: 7128, cert_hashes: ['abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG='] } }] as never
    vi.spyOn(link, 'wantsBluetoothFor').mockReturnValue(true)
    const bluetooth = vi.spyOn(iroh, 'postOnce').mockRejectedValue(new Error('lost'))
    // The connection Control has open, at that address.
    const socketStop = vi.spyOn(SocketActions, 'printerEmergencyStop').mockReturnValue(new Promise(() => {}) as never)
    const socket = { connection: { readyState: 1 }, retryNow: vi.fn(), close: vi.fn(), replaceIfSilentSince: vi.fn() }
    const before = { socket: Vue.$socket, apiUrl: store.state.config.apiUrl }
    Vue.$socket = socket as never
    store.state.config.apiUrl = at
    const leave = vi.fn()
    muon.setSignedOutNavigation(leave)
    storeToken('access-0')
    storeRefreshToken('refresh-0')
    muon.cloudState.account = { id: 'me', email: 'me@example.test' } as never
    muon.cloudState.endpointId = 'this-browser'
    muon.cloudState.config = { relay_url: 'https://relay.test' } as never
    try {
      sendStop({ id: 'p1', apiUrl: at, name: 'Elm', openAddress: true, store: { state: { config: { apiUrl: at } } } } as never)
      await vi.advanceTimersByTimeAsync(400)
      expect(muon.cloudState.account).not.toBeNull()
      const early = { dials: dial.mock.calls.length, bluetooth: bluetooth.mock.calls.length }
      await vi.advanceTimersByTimeAsync(200)
      // Ended by the one refused-session path, with the press still under way.
      expect(muon.cloudState.account).toBeNull()
      await vi.advanceTimersByTimeAsync(5_300)
      expect(grants).toBe(1)
      expect(socketStop).toHaveBeenCalledTimes(1)
      expect(socket.close).not.toHaveBeenCalled()
      // The address and the session held go on: a send with no answer for 2 s holds back none after it (KAN-14639).
      expect(sentTo.length).toBeGreaterThan(1)
      expect(sentTo.every(signal => !signal.aborted)).toBe(true)
      expect(held.fetch.mock.calls.length).toBeGreaterThan(1)
      expect(held.close).not.toHaveBeenCalled()
      expect(dial.mock.calls.length).toBeGreaterThan(early.dials)
      expect(bluetooth.mock.calls.length).toBeGreaterThan(early.bluetooth)
      expect(leave).not.toHaveBeenCalled()
      // Nor over the stop's answer: only once that is put away.
      await vi.advanceTimersByTimeAsync(5_000)
      expect(leave).not.toHaveBeenCalled()
      dismissStop()
      await vi.advanceTimersByTimeAsync(1_000)
      expect(leave).toHaveBeenCalledOnce()
    } finally {
      muon.setSignedOutNavigation(() => {})
      storeToken(null)
      storeRefreshToken(null)
      muon.cloudState.account = null as never
      muon.cloudState.endpointId = null
      muon.cloudState.config = null
      Vue.$socket = before.socket
      store.state.config.apiUrl = before.apiUrl
      vi.useRealTimers()
    }
  })
})
