import { beforeEach, describe, expect, it, vi } from 'vitest'
import { foreignRegistry, noteForeignForgotten, setForeignRecords } from '../registry'
import { loadForeignRecords, retryForeignRecords } from '../load'
import type { ForeignPrinterRecord } from '../types'

const read = vi.hoisted(() => vi.fn())
// `read` keeps its old shape: null is a database that did not answer (slow), 'failed' one that errored, a throw a throw.
vi.mock('../store', () => ({
  readForeignOutcome: async (...args: unknown[]) => {
    const value = await read(...args)
    if (value === 'failed') return { status: 'failed' }
    return value ? { status: 'ok', records: value } : { status: 'slow' }
  },
  DB_WRITE_TIMEOUT_MS: 10000
}))

const rec = (id: string) => ({ id, name: id, host: `${id}.local`, kind: 'octoprint', via: 'direct', formFactor: 'bed-slinger', addedAt: 1, credentialsRef: null }) as never
const instant = async () => {}

beforeEach(() => {
  read.mockReset()
  setForeignRecords([])
  foreignRegistry.loading = false
  foreignRegistry.unreadable = false
})

describe('loading the saved browser-only printers at start-up (KAN-9701)', () => {
  it('a healthy database sets the records and never marks loading', async () => {
    read.mockResolvedValueOnce([rec('a')])
    await loadForeignRecords(vi.fn(), instant)
    expect(foreignRegistry.records.map(r => r.id)).toEqual(['a'])
    expect(foreignRegistry.loading).toBe(false)
  })

  it('merges an initial read that finishes after mounting and keeps newer records', async () => {
    foreignRegistry.loading = true
    let finish!: (records: ForeignPrinterRecord[]) => void
    read.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    const ready = vi.fn()
    const pending = loadForeignRecords(ready, instant)
    setForeignRecords([rec('added-while-loading')])
    noteForeignForgotten('forgotten-while-loading')

    finish([rec('from-disk'), rec('forgotten-while-loading')])
    await pending

    expect(foreignRegistry.records.map(record => record.id)).toEqual(['added-while-loading', 'from-disk'])
    expect(foreignRegistry.loading).toBe(false)
    expect(ready).toHaveBeenCalledOnce()
  })

  it('a slow database: resolves at once as loading (not empty), then the records appear', async () => {
    read.mockResolvedValueOnce(null).mockResolvedValueOnce([rec('a')])
    const late = vi.fn()
    await loadForeignRecords(late, instant)
    expect(foreignRegistry.loading).toBe(true)
    expect(foreignRegistry.records).toEqual([])
    await vi.waitFor(() => expect(late).toHaveBeenCalledTimes(1))
    expect(foreignRegistry.records.map(r => r.id)).toEqual(['a'])
    expect(foreignRegistry.loading).toBe(false)
  })

  it('a database that does not answer is retried with backoff, still loading, until it does', async () => {
    read.mockResolvedValueOnce(null).mockResolvedValueOnce(null).mockResolvedValueOnce(null).mockResolvedValueOnce([rec('b')])
    const waits: number[] = []
    await loadForeignRecords(vi.fn(), async ms => { waits.push(ms) })
    await vi.waitFor(() => expect(foreignRegistry.records.map(r => r.id)).toEqual(['b']))
    expect(read).toHaveBeenCalledTimes(4)
    expect(waits).toEqual([0, 1000, 2000])
    expect(foreignRegistry.loading).toBe(false)
  })

  it('merges late records: a printer forgotten meanwhile stays gone and one added meanwhile stays', async () => {
    read.mockResolvedValueOnce(null).mockResolvedValueOnce([rec('gone'), rec('kept')])
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    const late = vi.fn()
    await loadForeignRecords(late, () => gate)
    foreignRegistry.records.push(rec('added'))
    noteForeignForgotten('gone')
    release()
    await vi.waitFor(() => expect(late).toHaveBeenCalled())
    expect(foreignRegistry.records.map(r => r.id).sort()).toEqual(['added', 'kept'])
  })

  it('after the retry budget: not loading, and the normal empty state (no printers, not unreadable)', async () => {
    read.mockResolvedValue(null)
    await loadForeignRecords(vi.fn(), instant)
    await vi.waitFor(() => expect(foreignRegistry.loading).toBe(false))
    expect(foreignRegistry.unreadable).toBe(false)
    expect(foreignRegistry.records).toEqual([])
    // The attempt count is bounded well under the old 1 + 40.
    expect(read.mock.calls.length).toBeLessThanOrEqual(1 + 12)
    // A Retry still starts a fresh read.
    read.mockReset()
    read.mockResolvedValueOnce([rec('c')])
    retryForeignRecords()
    expect(foreignRegistry.loading).toBe(true)
    expect(foreignRegistry.unreadable).toBe(false)
    await vi.waitFor(() => expect(foreignRegistry.records.map(r => r.id)).toEqual(['c']))
  })

  it('stops waiting when the Printers page read them first', async () => {
    read.mockResolvedValueOnce(null)
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    await loadForeignRecords(vi.fn(), () => gate)
    foreignRegistry.loading = false // loadForeign succeeded
    release()
    await Promise.resolve()
    await new Promise(resolve => setTimeout(resolve))
    expect(read).toHaveBeenCalledTimes(1)
  })

  it('a read that throws is the empty state: not loading, no printers, and Retry reads again', async () => {
    read.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('boom'))
    await loadForeignRecords(vi.fn(), instant)
    await vi.waitFor(() => expect(foreignRegistry.loading).toBe(false))
    expect(foreignRegistry.unreadable).toBe(false)
    expect(foreignRegistry.records).toEqual([])
    // Retry starts a new read and clears the state again.
    read.mockResolvedValueOnce([rec('d')])
    retryForeignRecords()
    expect(foreignRegistry.unreadable).toBe(false)
    expect(foreignRegistry.loading).toBe(true)
    await vi.waitFor(() => expect(foreignRegistry.records.map(r => r.id)).toEqual(['d']))
  })

  it('a hard failure on the first read is an answer: empty state at once, loading never set, no retries', async () => {
    read.mockResolvedValue('failed')
    const waits: number[] = []
    await loadForeignRecords(vi.fn(), async ms => { waits.push(ms) })
    expect(foreignRegistry.loading).toBe(false)
    expect(foreignRegistry.unreadable).toBe(false)
    expect(foreignRegistry.records).toEqual([])
    expect(read).toHaveBeenCalledTimes(1)
    expect(waits).toEqual([])
  })

  it('a hard failure during the background retries stops them at once and clears loading', async () => {
    read.mockResolvedValueOnce(null).mockResolvedValueOnce(null).mockResolvedValueOnce('failed').mockResolvedValue([rec('never')])
    await loadForeignRecords(vi.fn(), instant)
    await vi.waitFor(() => expect(foreignRegistry.loading).toBe(false))
    expect(read).toHaveBeenCalledTimes(3)
    expect(foreignRegistry.records).toEqual([])
    expect(foreignRegistry.unreadable).toBe(false)
  })

  it('a slow database stops being waited on within about 30 s (fake timers), then loading is cleared', async () => {
    vi.useFakeTimers()
    try {
      // Every read takes as long as it is allowed (the open never answers).
      read.mockImplementation((ms: number) => new Promise(resolve => setTimeout(() => resolve(null), ms)))
      const started = Date.now()
      await loadForeignRecords(vi.fn(), undefined, Promise.resolve({ status: 'slow' }))
      expect(foreignRegistry.loading).toBe(true)
      await vi.advanceTimersByTimeAsync(29000)
      expect(foreignRegistry.loading).toBe(true)
      await vi.advanceTimersByTimeAsync(2500)
      expect(foreignRegistry.loading).toBe(false)
      expect(Date.now() - started).toBeLessThan(32000)
      expect(foreignRegistry.records).toEqual([])
      expect(foreignRegistry.unreadable).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('a late success inside the window still merges: forgotten stays gone, added stays', async () => {
    vi.useFakeTimers()
    try {
      let calls = 0
      read.mockImplementation((ms: number) => new Promise(resolve => {
        calls++
        if (calls < 3) setTimeout(() => resolve(null), ms)
        else setTimeout(() => resolve([rec('gone'), rec('kept')]), 100)
      }))
      const late = vi.fn()
      await loadForeignRecords(late, undefined, Promise.resolve({ status: 'slow' }))
      foreignRegistry.records.push(rec('added'))
      noteForeignForgotten('gone')
      await vi.advanceTimersByTimeAsync(25000)
      expect(late).toHaveBeenCalledTimes(1)
      expect(foreignRegistry.records.map(r => r.id).sort()).toEqual(['added', 'kept'])
      expect(foreignRegistry.loading).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })
})
