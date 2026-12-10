import { beforeEach, describe, expect, it, vi } from 'vitest'

const read = vi.hoisted(() => vi.fn())
const made = vi.hoisted(() => [] as Array<{ id: string, onStatus: (cb: (s: unknown) => void) => void }>)
vi.mock('../store', () => ({
  readForeign: read,
  getCredentials: async () => null,
  forgetForeign: async () => {},
  DB_WRITE_TIMEOUT_MS: 10000
}))
vi.mock('../adapters', () => ({
  createAdapter: (record: { id: string }) => {
    let listener: (s: unknown) => void = () => {}
    const adapter = {
      id: record.id,
      onStatus: (cb: (s: unknown) => void) => { listener = cb },
      connect: async () => { listener({ state: 'online', message: null, file: null, progress: null, timeLeft: null, temps: [], cameraUrl: null }) },
      close: vi.fn()
    }
    made.push(adapter as never)
    return adapter
  }
}))

import { foreignRegistry, mergeForeignRecords, setForeignRecords } from '../registry'
import { adapterFor, connectAll, connectLate, liveForeign } from '../live'

const rec = (id: string) => ({ id, name: id, host: `${id}.local`, kind: 'octoprint', via: 'direct', formFactor: 'bed-slinger', addedAt: 1, credentialsRef: null }) as never

beforeEach(() => {
  setForeignRecords([])
  foreignRegistry.loading = false
})

describe('browser-only printers read late (KAN-9701)', () => {
  it('a first load that did not read leaves the load undone, then the late records get adapters and leave "connecting"', async () => {
    read.mockResolvedValueOnce(null)
    foreignRegistry.loading = true
    await connectAll() // the Printers page at /: nothing read yet
    expect(adapterFor('late')).toBeUndefined()
    mergeForeignRecords([rec('late')])
    foreignRegistry.loading = false
    await connectLate()
    expect(adapterFor('late')).toBeDefined()
    expect(liveForeign.status.late.state).toBe('online')
  })

  it('a read that succeeds first clears loading at once', async () => {
    // (a fresh module state: the previous test left `loaded` true, so ask via refresh-free path)
    vi.resetModules()
    read.mockResolvedValueOnce([rec('a')])
    const registry = await import('../registry')
    const live = await import('../live')
    registry.foreignRegistry.loading = true
    await live.loadForeign()
    expect(registry.foreignRegistry.loading).toBe(false)
    expect(registry.foreignRegistry.records.map(r => r.id)).toEqual(['a'])
  })
})
