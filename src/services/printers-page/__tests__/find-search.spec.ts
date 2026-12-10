import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createFindSearch, type FindResult } from '../find-search'

const workshop: FindResult<string> = { key: 'workshop', name: 'Workshop M1', route: 'network', entry: 'workshop' }

function setup (online = true, saved = new Set<string>()) {
  const stateChanged = vi.fn()
  const startNetwork = vi.fn()
  const startNearby = vi.fn()
  const stopNetwork = vi.fn()
  const stopNearby = vi.fn()
  const search = createFindSearch({
    online: () => online,
    saved: result => saved.has(result.key),
    network: receive => {
      startNetwork(receive)
      return stopNetwork
    },
    nearby: receive => {
      startNearby(receive)
      return stopNearby
    },
    changed: stateChanged
  })
  return { search, stateChanged, startNetwork, startNearby, stopNetwork, stopNearby }
}

describe('find search', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('starts in scan', () => {
    const { search, stateChanged, startNetwork, startNearby, stopNetwork, stopNearby } = setup()
    search.start()
    expect(stateChanged).toHaveBeenLastCalledWith(expect.objectContaining({ phase: 'scan', elapsed: 0 }))
    expect(startNetwork).toHaveBeenCalledOnce()
    expect(startNearby).toHaveBeenCalledOnce()
    vi.advanceTimersByTime(6000)
    expect(stateChanged).toHaveBeenLastCalledWith(expect.objectContaining({ phase: 'scan', elapsed: 6 }))
    search.stop()
    expect(stopNetwork).toHaveBeenCalledOnce()
    expect(stopNearby).toHaveBeenCalledOnce()
  })

  it('none after 12 s', () => {
    const { search, stateChanged } = setup()
    search.start()
    vi.advanceTimersByTime(11999)
    expect(stateChanged.mock.lastCall?.[0].phase).toBe('scan')
    vi.advanceTimersByTime(1)
    expect(stateChanged).toHaveBeenLastCalledWith(expect.objectContaining({ phase: 'none', relative: '12 s ago' }))
    vi.advanceTimersByTime(50000)
    expect(stateChanged).toHaveBeenLastCalledWith(expect.objectContaining({ phase: 'none', relative: '1 min ago' }))
    search.stop()
  })

  it('found on an answer', () => {
    const { search, stateChanged, startNetwork, startNearby, stopNearby } = setup()
    search.start()
    startNetwork.mock.calls[0][0](workshop)
    vi.advanceTimersByTime(12000)
    expect(stateChanged).toHaveBeenLastCalledWith(expect.objectContaining({
      phase: 'found',
      results: [expect.objectContaining({ ...workshop, relative: '12 s ago' })]
    }))
    startNearby.mock.calls[0][0]({ ...workshop, key: 'quill', route: 'bluetooth' })
    expect(stateChanged.mock.lastCall?.[0].results).toHaveLength(2)
    expect(stopNearby).not.toHaveBeenCalled()
    search.stop()
  })

  it('restart', () => {
    const { search, stateChanged, startNetwork, stopNetwork } = setup()
    search.start()
    vi.advanceTimersByTime(12000)
    search.start()
    startNetwork.mock.calls[0][0](workshop)
    expect(stateChanged).toHaveBeenLastCalledWith(expect.objectContaining({ phase: 'scan', elapsed: 0 }))
    expect(stopNetwork).toHaveBeenCalledOnce()
    expect(startNetwork).toHaveBeenCalledTimes(2)
    search.stop()
  })

  it('saved printers are not found', () => {
    const { search, stateChanged, startNetwork } = setup(true, new Set([workshop.key]))
    search.start()
    startNetwork.mock.calls[0][0](workshop)
    vi.advanceTimersByTime(12000)
    expect(stateChanged).toHaveBeenLastCalledWith(expect.objectContaining({ phase: 'none', results: [] }))
    search.stop()
  })

  it('offline skips the network', () => {
    const { search, stateChanged, startNetwork, startNearby } = setup(false)
    search.start()
    expect(stateChanged).toHaveBeenLastCalledWith(expect.objectContaining({ phase: 'scan', offline: true }))
    expect(startNetwork).not.toHaveBeenCalled()
    expect(startNearby).toHaveBeenCalledOnce()
    search.stop()
  })
})
