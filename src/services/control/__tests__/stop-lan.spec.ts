/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 *
 * KAN-9628: the emergency stop on the WebTransport route.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { sendStop, useStopRoutes } from '../emergency-stop'
import { stopRoutes } from '../stop-ways'
import { forgetLanMemory, holdLanSession, lanJustFailed } from '@/services/muon-cloud/wt-route'
import * as iroh from '@/services/muon-cloud/iroh'
import { discoveryState } from '@/services/muon-cloud/discovery'
import { localSession } from '@/services/muon-cloud/local-session'
import { WT_API_URL } from '@/services/muon-cloud/origin'
import store from '@/store'

const stopped = () => new Response('{"result":"ok"}', { status: 200 })
const session = () => ({ closed: false, close: vi.fn(), openWebSocket: vi.fn(), fetch: vi.fn(async () => stopped()) })

beforeEach(() => {
  forgetLanMemory()
  Object.assign(window, { WebTransport: class {} })
  discoveryState.cloud = []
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
    expect(held.fetch).toHaveBeenCalledWith('/printer/emergency_stop', expect.objectContaining({ method: 'POST' }))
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
