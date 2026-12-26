import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Answer, Ask } from '../serve'

const engine = vi.hoisted(() => ({
  draw: vi.fn(),
  settle: vi.fn(),
  setScreen: vi.fn(() => true),
  setPrint: vi.fn(),
  setNib: vi.fn(),
  setLoose: vi.fn(),
  * warm () { yield; yield }
}))
vi.mock('../engine', () => ({ createEngine: vi.fn(async () => engine) }))
const { serve } = await import('../serve')

/** A canvas whose graphics are as a test wants them: drawn by whom, and lost or not. */
function canvas (renderer: string) {
  const state = { lost: false }
  const gl = { RENDERER: 1, getExtension: () => null, getParameter: () => renderer, isContextLost: () => state.lost }
  const c = Object.assign(document.createElement('canvas'), { getContext: () => gl })
  return { c, state }
}
const frame = { w: 10, h: 10, ratio: 1, done: 0, fresh: 0, nib: null, pose: { head: [0, 0] } } as unknown as Extract<Ask, { t: 'frame' }>['f']

describe('whoever draws', () => {
  let said: Answer[]
  let take: (a: Ask) => void
  const kinds = () => said.map(a => a.t)
  const start = async (renderer = 'Apple M4', soft: boolean | null = null) => {
    const { c, state } = canvas(renderer)
    // The page is asked who draws on a canvas of its own first.
    vi.spyOn(document, 'createElement').mockReturnValue(canvas(renderer).c)
    take({ t: 'start', canvas: c, model: new ArrayBuffer(0), soft, low: false, glass: 'auto' })
    await vi.advanceTimersByTimeAsync(50)
    return { c, state }
  }
  beforeEach(() => {
    vi.useFakeTimers()
    engine.draw.mockReset()
    said = []
    take = serve(a => said.push(a))
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('answers every frame it is asked for, and says it is at work before the first', async () => {
    await start()
    take({ t: 'frame', f: frame, still: true })
    await vi.advanceTimersByTimeAsync(500)
    expect(kinds()).toEqual(['ready', 'busy', 'busy', 'drawn'])
    take({ t: 'frame', f: frame, still: true })
    await vi.advanceTimersByTimeAsync(50)
    expect(kinds().slice(-1)).toEqual(['drawn'])
    expect(engine.draw).toHaveBeenCalledTimes(2)
  })

  it('tells the drawing how far the belts have run since the picture before', async () => {
    await start()
    for (const head of [[0, 0], [3, 0], [3, 5], [1, 9]]) {
      take({ t: 'frame', f: { ...frame, pose: { ...frame.pose, head: head as [number, number] } }, still: false })
      await vi.advanceTimersByTimeAsync(500)
    }
    const ran = engine.draw.mock.calls.map(([f]) => f.ran)
    expect(ran.slice(-4)).toEqual([[0, 0, 0], [3, 3, -3], [0, 5, 5], [-2, 2, 6]])
  })

  it('says it has failed when drawing goes wrong, instead of saying nothing', async () => {
    await start()
    engine.draw.mockImplementation(() => { throw new Error('out of memory') })
    take({ t: 'frame', f: frame, still: true })
    await vi.advanceTimersByTimeAsync(500)
    expect(said.at(-1)).toEqual({ t: 'failed', why: 'out of memory' })
  })

  it('says so when its graphics are gone, though nobody told it', async () => {
    const { state } = await start()
    take({ t: 'frame', f: frame, still: true })
    await vi.advanceTimersByTimeAsync(500)
    state.lost = true
    take({ t: 'frame', f: frame, still: true })
    await vi.advanceTimersByTimeAsync(50)
    expect(said.at(-1)).toEqual({ t: 'lost' })
  })

  it.each([['llvmpipe (LLVM 15.0.7)', null], ['Apple M4', true]] as const)('never draws on the page itself without a graphics chip (%s)', async (renderer, soft) => {
    await start(renderer, soft)
    expect(said).toEqual([expect.objectContaining({ t: 'failed', forGood: true })])
    take({ t: 'frame', f: frame, still: true })
    await vi.advanceTimersByTimeAsync(500)
    expect(engine.draw).not.toHaveBeenCalled()
  })
})
