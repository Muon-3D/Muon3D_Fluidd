// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'

/** A request that never fires an event, the way a stuck IndexedDB open behaves. */
function request () {
  return { result: undefined as unknown, error: null } as Record<string, any>
}

async function freshStore (indexedDB: unknown) {
  vi.resetModules()
  vi.stubGlobal('indexedDB', indexedDB)
  return await import('../store')
}

/** A database whose `printers` store answers getAll with `rows`, and whose writes complete. */
function fakeDb (rows: unknown[] = []) {
  const db: Record<string, any> = {
    close: vi.fn(),
    onversionchange: null,
    objectStoreNames: { contains: () => true },
    transaction: () => {
      const tx: Record<string, any> = {}
      tx.objectStore = () => ({
        getAll: () => { const r: Record<string, any> = {}; setTimeout(() => { r.result = rows; r.onsuccess() }); return r },
        get: () => { const r: Record<string, any> = {}; setTimeout(() => { r.result = undefined; r.onsuccess() }); return r },
        put: () => {},
        delete: () => {},
        count: () => { const r: Record<string, any> = {}; setTimeout(() => { r.result = 1; r.onsuccess() }); return r }
      })
      // The transaction completes as soon as the caller listens for it.
      Object.defineProperty(tx, 'oncomplete', { get: () => undefined, set (fn: () => void) { setTimeout(fn, 5) } })
      return tx
    }
  }
  return db
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('browser-only printers database that does not answer (KAN-9701)', () => {
  it('readForeign says null (not []) once the open times out; listForeign resolves [] instead of hanging', async () => {
    vi.useFakeTimers()
    const { readForeign, listForeign, DB_OPEN_TIMEOUT_MS } = await freshStore({ open: () => request() })
    let out: unknown = 'pending'
    const reading = readForeign().then(r => { out = r })
    await vi.advanceTimersByTimeAsync(DB_OPEN_TIMEOUT_MS - 1)
    expect(out).toBe('pending')
    await vi.advanceTimersByTimeAsync(1)
    await reading
    expect(out).toBeNull()
    let listed: unknown
    const listing = listForeign().then(r => { listed = r })
    await vi.advanceTimersByTimeAsync(DB_OPEN_TIMEOUT_MS)
    await listing
    expect(listed).toEqual([])
  })

  it('a slow open (answers after the first read gave up) is kept and read by the next one', async () => {
    vi.useFakeTimers()
    const req = request()
    const open = vi.fn(() => req)
    const { readForeign, DB_OPEN_TIMEOUT_MS } = await freshStore({ open })
    const first = readForeign()
    await vi.advanceTimersByTimeAsync(DB_OPEN_TIMEOUT_MS)
    expect(await first).toBeNull()
    const second = readForeign(10000)
    // The same pending open: not a second one.
    expect(open).toHaveBeenCalledTimes(1)
    const db = fakeDb([{ id: 'a' }])
    req.result = db
    req.onsuccess()
    await vi.advanceTimersByTimeAsync(10)
    expect(await second).toEqual([{ id: 'a' }])
    expect(db.close).not.toHaveBeenCalled()
  })

  it('handles onblocked: null at once, and the next read starts a new open', async () => {
    const req = request()
    const second = request()
    const open = vi.fn().mockReturnValueOnce(req).mockReturnValue(second)
    const { readForeign } = await freshStore({ open })
    const reading = readForeign()
    await Promise.resolve()
    req.onblocked()
    expect(await reading).toBeNull()
    readForeign().catch(() => {})
    await Promise.resolve()
    expect(open).toHaveBeenCalledTimes(2)
    // The blocked open answering later is closed, not kept.
    const stray = fakeDb()
    req.result = stray
    req.onsuccess()
    expect(stray.close).toHaveBeenCalledTimes(1)
  })

  it('closes the connection on versionchange so it never blocks another tab', async () => {
    vi.useFakeTimers()
    const req = request()
    const { readForeign } = await freshStore({ open: () => req })
    const reading = readForeign()
    const db = fakeDb([])
    req.result = db
    req.onsuccess()
    await vi.advanceTimersByTimeAsync(10)
    await reading
    expect(typeof db.onversionchange).toBe('function')
    db.onversionchange()
    expect(db.close).toHaveBeenCalledTimes(1)
  })

  it('a write waits longer than a read: an open that answers at 3 s fails a read but not forgetForeign', async () => {
    vi.useFakeTimers()
    const req = request()
    const { readForeign, forgetForeign, DB_OPEN_TIMEOUT_MS } = await freshStore({ open: () => req })
    const reading = readForeign()
    const writing = forgetForeign('x').then(() => 'done', e => `failed: ${(e as Error).message}`)
    await vi.advanceTimersByTimeAsync(DB_OPEN_TIMEOUT_MS)
    expect(await reading).toBeNull()
    await vi.advanceTimersByTimeAsync(2000)
    req.result = fakeDb()
    req.onsuccess()
    await vi.advanceTimersByTimeAsync(50)
    expect(await writing).not.toMatch(/timed out/)
  })
})
