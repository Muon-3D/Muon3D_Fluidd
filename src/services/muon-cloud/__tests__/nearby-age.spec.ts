/** KAN-12455: the service's same-network list carries the time it was read, and a read begun on an old network is dropped. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/store', () => ({ default: { state: { config: {} }, dispatch: vi.fn(), commit: vi.fn() } }))

const row = (id: string) => ({ printer_id: id, name: id, model: 'M1', linked: false, local_addrs: [] as string[] })
const NOW = 1_800_000_000_000

describe('the age of the same-network list', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  async function load (nearby: () => Promise<unknown>) {
    vi.doMock('../api', async orig => ({ ...(await orig<object>()), cloudApi: { nearby, nearby6: vi.fn().mockResolvedValue({ printers: [] }) } }))
    return import('../discovery')
  }

  it('records when it was read, and that nothing was read when the read fails', async () => {
    const nearby = vi.fn().mockResolvedValueOnce({ printers: [row('a')] }).mockRejectedValueOnce(new Error('offline'))
    const d = await load(nearby)
    await d.refreshCloudNearby()
    expect(d.discoveryState.cloudAt).toBe(NOW)
    vi.setSystemTime(NOW + 60_000)
    await d.refreshCloudNearby()
    expect(d.discoveryState.cloud).toEqual([])
    expect(d.discoveryState.cloudAt).toBe(0)
  })

  it('invalidating keeps the printers but lets none of them count as live', async () => {
    const d = await load(vi.fn().mockResolvedValue({ printers: [row('a')] }))
    await d.refreshCloudNearby()
    d.invalidateCloudNearby()
    expect(d.discoveryState.cloudAt).toBe(0)
    expect(d.discoveryState.cloud).toHaveLength(1)
  })

  it('drops an answer that was on its way when the network changed', async () => {
    let answer: (v: unknown) => void = () => {}
    const nearby = vi.fn()
      .mockImplementationOnce(() => new Promise(resolve => { answer = resolve }))
      .mockResolvedValueOnce({ printers: [row('new')] })
    const d = await load(nearby)
    const old = d.refreshCloudNearby()
    d.invalidateCloudNearby()
    await d.refreshCloudNearby()
    expect(d.discoveryState.cloud.map(p => p.printerId)).toEqual(['new'])
    answer({ printers: [row('old')] })
    await old
    expect(d.discoveryState.cloud.map(p => p.printerId)).toEqual(['new'])
    expect(d.discoveryState.cloudAt).toBe(NOW)
  })
})
