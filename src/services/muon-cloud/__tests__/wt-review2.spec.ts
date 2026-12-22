/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 *
 * KAN-9628, the second review's second read.
 */
import axios from 'axios'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { actionsInFlight, trackActions } from '@/services/http-actions'
import { bindHttpClientToPrinterTransport } from '@/services/managed-session/httpTransportBinding'
import { WebTransportPrinterTransport } from '@/services/managed-transport/webTransport'
import { resolveCameraUrl, CAMERA_NOT_OVER_THIS } from '@/services/camera/secure-url'
import { WT_API_URL } from '@/services/muon-cloud/origin'

afterEach(() => { vi.useRealTimers() })

describe('counting actions under way', () => {
  it('comes back down when the request is cut or aborted and the error names no request', async () => {
    const http = axios.create()
    trackActions(http)
    const release = bindHttpClientToPrinterTransport(http, {
      fetch: vi.fn(async () => { throw new Error('wt: closed') }), openWebSocket: vi.fn(), close: vi.fn()
    } as never)
    await expect(http.post('/server/aux/wifi', {})).rejects.toThrow()
    const controller = new AbortController()
    controller.abort()
    await expect(http.post('/server/files/upload', {}, { signal: controller.signal })).rejects.toBeTruthy()
    expect(actionsInFlight()).toBe(0)
    release()
  })
})

describe('the local network question', () => {
  const connect = (dial: () => Promise<never>, asking: () => Promise<boolean>) =>
    WebTransportPrinterTransport.connect({ printerId: 'p1', target: { addrs: ['192.168.1.20'], port: 7128, certHashes: ['x'] }, dial, urlFor: a => `https://${a}`, asking })

  it('a dial that fails at once is not repeated while the question reads the same: a dismissed one is not raised again', async () => {
    vi.useFakeTimers()
    const dial = vi.fn(async () => { throw new Error('wt: closed') })
    let ended = false
    const done = connect(dial, async () => true).catch(() => 'failed').finally(() => { ended = true })
    // A dismissed question: the other way is offered at once, not after the 45 s a person has to answer.
    await vi.advanceTimersByTimeAsync(3_000)
    expect(ended).toBe(true)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(await done).toBe('failed')
    expect(dial).toHaveBeenCalledTimes(1)
  })

  it('and is made again once the question is answered', async () => {
    vi.useFakeTimers()
    let asking = true
    const dial = vi.fn(async () => { throw new Error('wt: closed') })
    const done = connect(dial, async () => asking).catch(() => 'failed')
    await vi.advanceTimersByTimeAsync(1_000)
    asking = false
    await vi.advanceTimersByTimeAsync(2_000)
    expect(await done).toBe('failed')
    expect(dial).toHaveBeenCalledTimes(2)
  })
})

describe('an absolute camera address of the printer', () => {
  it('says the same as a relative one', () => {
    const camera = resolveCameraUrl('http://192.168.1.20/webcam/?action=stream',
      { pageUrl: 'https://control.muon3d.com/', apiUrl: WT_API_URL, printerHosts: ['192.168.1.20'] })
    expect(camera).toMatchObject({ blocked: true, reason: CAMERA_NOT_OVER_THIS })
  })
})
