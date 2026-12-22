/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 *
 * KAN-9628: the emergency stop on the WebTransport route.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { sendStop, useStopRoutes } from '../emergency-stop'
import { stopRoutes } from '../stop-ways'
import { forgetLanMemory, holdLanSession } from '@/services/muon-cloud/wt-route'
import * as iroh from '@/services/muon-cloud/iroh'
import { discoveryState } from '@/services/muon-cloud/discovery'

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

  it('raises no local network prompt: it dials nothing while the browser would ask', async () => {
    vi.stubGlobal('navigator', { permissions: { query: async () => ({ state: 'prompt' }) } })
    const dial = vi.spyOn(iroh, 'dialWebTransport').mockResolvedValue(session() as never)
    vi.spyOn(iroh, 'webTransportAvailable').mockResolvedValue(true)
    discoveryState.cloud = [{ printerId: 'p1', name: 'Elm', model: 'M1', linked: false, localAddrs: ['192.168.1.20'], wt: { port: 7128, cert_hashes: ['abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG='] } }] as never
    await sendStop({ id: 'p1', apiUrl: '', name: 'Elm', store: null })
    expect(dial).not.toHaveBeenCalled()
  }, 20000)
})
