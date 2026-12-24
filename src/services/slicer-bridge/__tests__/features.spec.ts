import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { askSlicerFeatures, noteSlicerFeatures, resetSlicerFeatures, slicerFeatures } from '../features'

const URL_ = new URL('https://slicer.test/embed.html')
const hello = (features?: string[]) => ({ protocol: 'printer-bridge', type: 'hello', versions: [1], app: 'muon3d-slicer', appVersion: '1', nonce: 'a'.repeat(32), features })
const frames = () => [...document.querySelectorAll('iframe')]

/** What the slicer in the frame, or something else, says to the page. */
function say (data: unknown, { source = frames()[0]?.contentWindow as Window | null, origin = 'https://slicer.test' } = {}) {
  window.dispatchEvent(new MessageEvent('message', { data, origin, source }))
}

describe('what the slicer says it can do, before it is opened (KAN-12617)', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => {
    vi.useRealTimers()
    resetSlicerFeatures()
    frames().forEach(f => f.remove())
  })

  it('asks once, in a frame nobody sees or reaches, and takes the frame away with the answer', async () => {
    const asked = askSlicerFeatures(URL_)
    askSlicerFeatures(URL_)
    expect(frames()).toHaveLength(1)
    const [frame] = frames()
    expect([frame.src, frame.getAttribute('aria-hidden'), frame.tabIndex]).toEqual([URL_.href, 'true', -1])
    expect(frame.getAttribute('sandbox')).not.toContain('allow-top-navigation')
    expect(slicerFeatures).toEqual({ list: null, asking: true })
    say(hello(['models.open', 'models.prepare']))
    await asked
    expect(slicerFeatures).toEqual({ list: ['models.open', 'models.prepare'], asking: false })
    expect(frames()).toHaveLength(0)
    await askSlicerFeatures(URL_)
    expect(frames()).toHaveLength(0)
  })

  it('believes only that frame, at that origin, and only a hello', () => {
    askSlicerFeatures(URL_)
    say(hello(['models.prepare']), { source: window })
    say(hello(['models.prepare']), { origin: 'https://other.test' })
    say({ type: 'hello', features: ['models.prepare'] })
    expect(slicerFeatures.list).toBeNull()
  })

  it('an older slicer lists none; one that never answers is given up on, and asked again next time', async () => {
    askSlicerFeatures(URL_)
    say(hello())
    expect(slicerFeatures.list).toEqual([])
    resetSlicerFeatures()
    const asked = askSlicerFeatures(URL_)
    await vi.advanceTimersByTimeAsync(20_000)
    await asked
    expect(slicerFeatures).toEqual({ list: null, asking: false })
    expect(frames()).toHaveLength(0)
    askSlicerFeatures(URL_)
    expect(frames()).toHaveLength(1)
  })

  it('the slicer that Slice opened has said it already', async () => {
    noteSlicerFeatures(['models.prepare'])
    await askSlicerFeatures(URL_)
    expect(frames()).toHaveLength(0)
  })
})
