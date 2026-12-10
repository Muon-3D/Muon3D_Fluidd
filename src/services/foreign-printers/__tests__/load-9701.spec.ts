import { beforeEach, describe, expect, it, vi } from 'vitest'
import { foreignRegistry, noteForeignForgotten, setForeignRecords } from '../registry'
import { loadForeignRecords, retryForeignRecords } from '../load'

const read = vi.hoisted(() => vi.fn())
vi.mock('../store', () => ({ readForeign: read, DB_WRITE_TIMEOUT_MS: 10000 }))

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

  it('after the retry budget: not loading, not "none": unreadable, and Retry reads again', async () => {
    read.mockResolvedValue(null)
    await loadForeignRecords(vi.fn(), instant)
    await vi.waitFor(() => expect(foreignRegistry.unreadable).toBe(true))
    expect(foreignRegistry.loading).toBe(false)
    expect(read).toHaveBeenCalledTimes(1 + 40)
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

  it('a read that throws is unreadable (with the Retry state), not loading and not "none"', async () => {
    read.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('boom'))
    await loadForeignRecords(vi.fn(), instant)
    await vi.waitFor(() => expect(foreignRegistry.unreadable).toBe(true))
    expect(foreignRegistry.loading).toBe(false)
    expect(foreignRegistry.records).toEqual([])
    // Retry starts a new read and clears the state again.
    read.mockResolvedValueOnce([rec('d')])
    retryForeignRecords()
    expect(foreignRegistry.unreadable).toBe(false)
    expect(foreignRegistry.loading).toBe(true)
    await vi.waitFor(() => expect(foreignRegistry.records.map(r => r.id)).toEqual(['d']))
  })
})
