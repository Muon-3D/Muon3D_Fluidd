/**
 * KAN-9628: the camera over the WebTransport session, as pictures asked one at a time. Timing is faked, so the measured
 * rate is the pacing's own for a stated answer time.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CAMERA_SILENT, NO_CAMERA_PATH, SnapshotFeed, forgetRequestsUnderWay, sessionSnapshotPath, type SnapshotFeedOptions } from '../session-camera'
import { holdCameras } from '@/services/managed-transport/priority'
import { WT_API_URL } from '@/services/muon-cloud/origin'

/** A picture answer whose body says which one it is (jsdom's Blob cannot be read back). */
const picture = (n: number) => ({ ok: true, status: 200, headers: new Headers({ 'content-type': 'image/jpeg' }), blob: async () => `frame ${n}` }) as unknown as Response
const later = <T>(ms: number, value: () => T) => new Promise<T>(resolve => setTimeout(() => resolve(value()), ms))

function feed (answer: (n: number) => Promise<Response>, over: Partial<SnapshotFeedOptions> = {}) {
  const drawn: string[] = []
  const closed: string[] = []
  const failed: string[] = []
  let n = 0
  const fetch = vi.fn(() => answer(++n))
  const f = new SnapshotFeed({
    key: 'cam',
    fetch,
    decode: async blob => { const text = blob as unknown as string; return { text, close: () => closed.push(text) } as unknown as ImageBitmap },
    draw: bitmap => drawn.push((bitmap as any).text),
    fail: line => failed.push(line),
    ...over
  })
  return { f, fetch, drawn, closed, failed }
}

const run = (ms: number) => vi.advanceTimersByTimeAsync(ms)

beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] }); forgetRequestsUnderWay() })
afterEach(() => { vi.useRealTimers() })

describe('pictures', () => {
  it('appear and change, every bitmap closed, about ten a second when the printer answers in 30 ms', async () => {
    const t = feed(n => later(30, () => picture(n)))
    t.f.start()
    await run(5_000)
    t.f.stop()
    expect(t.drawn.slice(0, 3)).toEqual(['frame 1', 'frame 2', 'frame 3'])
    expect(t.closed).toEqual(t.drawn)
    const rate = t.drawn.length / 5
    console.info(`picture rate, 30 ms answers: ${rate}/s`)
    expect(rate).toBeGreaterThanOrEqual(8)
    expect(rate).toBeLessThanOrEqual(10.2)
  })

  it('slows by itself on a weak network and never has two requests out', async () => {
    let out = 0
    let most = 0
    const t = feed(n => { most = Math.max(most, ++out); return later(800, () => { out--; return picture(n) }) })
    t.f.start()
    await run(10_000)
    t.f.stop()
    expect(most).toBe(1)
    console.info(`picture rate, 800 ms answers: ${t.drawn.length / 10}/s`)
    expect(t.drawn.length).toBeLessThanOrEqual(10)
    expect(t.drawn.length).toBeGreaterThanOrEqual(8)
  })

  it('a viewer replaced while a request is out waits for it instead of asking beside it', async () => {
    const first = feed(n => later(5_000, () => picture(n)))
    first.f.start()
    await run(10)
    first.f.stop()
    const second = feed(n => later(30, () => picture(n)))
    second.f.start()
    await run(4_000)
    expect(second.fetch).not.toHaveBeenCalled()
    await run(1_100)
    expect(second.fetch).toHaveBeenCalled()
    expect(first.drawn).toEqual([])
    second.f.stop()
  })

  it('stop drops the answer still on its way and asks no more', async () => {
    const t = feed(n => later(100, () => picture(n)))
    t.f.start()
    await run(50)
    t.f.stop()
    await run(2_000)
    expect(t.fetch).toHaveBeenCalledTimes(1)
    expect(t.drawn).toEqual([])
  })

  it('a picture decoded after stop is closed, not drawn', async () => {
    let finish!: () => void
    const close = vi.fn()
    const t = feed(async n => picture(n), { decode: () => new Promise(resolve => { finish = () => resolve({ close } as any) }) })
    t.f.start()
    await run(10)
    t.f.stop()
    finish()
    await run(10)
    expect(close).toHaveBeenCalled()
    expect(t.drawn).toEqual([])
  })

  it('asks nothing while a stop, a print start or an upload is under way, and goes on after', async () => {
    const t = feed(n => later(30, () => picture(n)))
    t.f.start()
    await run(500)
    const release = holdCameras()
    await run(100)
    const asked = t.fetch.mock.calls.length
    await run(3_000)
    expect(t.fetch.mock.calls.length).toBe(asked)
    release()
    await run(500)
    expect(t.fetch.mock.calls.length).toBeGreaterThan(asked)
    t.f.stop()
  })
})

describe('failure', () => {
  it.each([403, 404])('an older printer (%i) gives a plain line at once and is not asked again', async status => {
    const t = feed(async () => new Response('', { status }))
    t.f.start()
    await run(60_000)
    expect(t.failed).toEqual([NO_CAMERA_PATH])
    expect(t.fetch).toHaveBeenCalledTimes(1)
  })

  it('a page where a picture should be is the same', async () => {
    const t = feed(async () => new Response('<html>', { status: 200, headers: { 'content-type': 'text/html' } }))
    t.f.start()
    await run(1_000)
    expect(t.failed).toEqual([NO_CAMERA_PATH])
  })

  it('other errors are tried three more times, then a line; start again is the retry', async () => {
    const t = feed(async () => new Response('', { status: 502 }))
    t.f.start()
    await run(60_000)
    expect(t.fetch).toHaveBeenCalledTimes(4)
    expect(t.failed).toEqual([CAMERA_SILENT])
    t.f.start()
    await run(10)
    expect(t.fetch).toHaveBeenCalledTimes(5)
    t.f.stop()
  })

  it('a request that never answers gives a line, and nothing is asked beside it', async () => {
    const t = feed(() => new Promise<Response>(() => {}))
    t.f.start()
    await run(11_000)
    expect(t.failed).toEqual([CAMERA_SILENT])
    expect(t.fetch).toHaveBeenCalledTimes(1)
  })
})

describe('the path asked', () => {
  const ctx = { pageUrl: 'https://control.muon3d.com/', apiUrl: WT_API_URL, printerHosts: ['192.168.1.20'] }
  const path = (snapshot_url: string, stream_url = '') => sessionSnapshotPath({ snapshot_url, stream_url }, ctx)

  it("is the printer's own /webcam address", () => {
    expect(path('/webcam/?action=snapshot')).toBe('/webcam/?action=snapshot')
    expect(path('http://192.168.1.20/webcam2/?action=snapshot')).toBe('/webcam2/?action=snapshot')
    expect(path('', '/webcam/?action=stream')).toBe('/webcam/?action=snapshot')
  })

  it('is never a stream, another machine, another path, or on another route', () => {
    expect(path('/webcam/?action=stream')).toBeNull()
    expect(path('http://192.168.1.99/webcam/?action=snapshot')).toBeNull()
    expect(path('/webcam/../printer/emergency_stop')).toBeNull()
    expect(sessionSnapshotPath({ snapshot_url: '/webcam/?action=snapshot' }, { ...ctx, apiUrl: 'https://printer.example' })).toBeNull()
  })
})
