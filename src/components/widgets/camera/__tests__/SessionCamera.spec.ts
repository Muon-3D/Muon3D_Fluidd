/** KAN-9628: the viewer draws the pictures, stops when unseen and says plainly when they cannot be had. */
import Vue from 'vue'
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import SessionCamera from '../SessionCamera.vue'
import { forgetRequestsUnderWay } from '@/services/camera/session-camera'
import { WT_API_URL } from '@/services/muon-cloud/origin'

const session = vi.hoisted(() => ({ fetch: vi.fn() }))
vi.mock('@/services/muon-cloud/wt-route', () => ({ currentLanSession: () => session }))

const camera = { uid: 'a', name: 'Bed', service: 'mjpegstreamer-adaptive', snapshot_url: '/webcam/?action=snapshot', stream_url: '/webcam/?action=stream', rotation: 0 }
const answer = (status = 200) => ({ ok: status === 200, status, headers: new Headers({ 'content-type': 'image/jpeg' }), blob: async () => 'jpeg' })

let intersect: (seen: boolean) => void
const drawImage = vi.fn()
const close = vi.fn()
let hidden = false

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  forgetRequestsUnderWay()
  hidden = false
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
  Object.defineProperty(document, 'URL', { configurable: true, get: () => 'https://control.muon3d.com/' })
  vi.stubGlobal('IntersectionObserver', class {
    constructor (tell: (e: any[]) => void) { intersect = seen => tell([{ isIntersecting: seen }]) }
    observe () {}
    disconnect () {}
  })
  vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 640, height: 480, close })))
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage } as any)
  session.fetch.mockReset().mockImplementation(async () => answer())
  drawImage.mockClear()
  close.mockClear()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const show = () => mount(SessionCamera, {
  propsData: { camera },
  mocks: { $store: { state: { config: { apiUrl: WT_API_URL }, server: {} } } }
})
const run = async (ms: number) => { await vi.advanceTimersByTimeAsync(ms); await Vue.nextTick() }

describe('the session camera', () => {
  it('asks nothing until it is seen, then draws picture after picture on its canvas', async () => {
    const view = show()
    await run(1_000)
    expect(session.fetch).not.toHaveBeenCalled()
    intersect(true)
    await run(1_000)
    expect(session.fetch).toHaveBeenCalledWith('/webcam/?action=snapshot')
    expect(drawImage.mock.calls.length).toBeGreaterThanOrEqual(5)
    expect(close.mock.calls.length).toBe(drawImage.mock.calls.length)
    expect((view.find('canvas').element as HTMLCanvasElement).width).toBe(640)
    view.destroy()
  })

  it.each([
    ['scrolled out of view', () => intersect(false)],
    ['the tab is hidden', () => { hidden = true; document.dispatchEvent(new Event('visibilitychange')) }]
  ])('stops when %s and goes on when seen again', async (_name, leave) => {
    const view = show()
    intersect(true)
    await run(500)
    leave()
    const asked = session.fetch.mock.calls.length
    await run(2_000)
    expect(session.fetch.mock.calls.length).toBe(asked)
    hidden = false
    document.dispatchEvent(new Event('visibilitychange'))
    intersect(true)
    await run(500)
    expect(session.fetch.mock.calls.length).toBeGreaterThan(asked)
    view.destroy()
  })

  it('asks nothing after the page is left', async () => {
    const view = show()
    intersect(true)
    await run(500)
    view.destroy()
    const asked = session.fetch.mock.calls.length
    await run(5_000)
    expect(session.fetch.mock.calls.length).toBe(asked)
  })

  it('says it plainly for an older printer, and Retry asks once more', async () => {
    session.fetch.mockImplementation(async () => answer(404))
    const view = show()
    intersect(true)
    await run(30_000)
    expect(view.text()).toContain("This printer can't send the camera over this connection.")
    expect(session.fetch).toHaveBeenCalledTimes(1)
    await view.find('button').trigger('click')
    await run(30_000)
    expect(session.fetch).toHaveBeenCalledTimes(2)
    view.destroy()
  })

  it('another address after a failure is tried without being asked to', async () => {
    session.fetch.mockImplementation(async (path: string) => answer(path.startsWith('/webcam2') ? 200 : 404))
    const view = show()
    intersect(true)
    await run(1_000)
    await view.setProps({ camera: { ...camera, snapshot_url: '/webcam2/?action=snapshot' } })
    await run(1_000)
    expect(session.fetch).toHaveBeenLastCalledWith('/webcam2/?action=snapshot')
    expect(drawImage).toHaveBeenCalled()
    view.destroy()
  })
})
