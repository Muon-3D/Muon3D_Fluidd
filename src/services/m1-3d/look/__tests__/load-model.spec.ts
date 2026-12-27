import { deflateRawSync } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

describe('the model on its way', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })
  const good = () => new Response(deflateRawSync(Buffer.from([1, 2, 3])))

  it('is fetched once, for every view', async () => {
    const fetched = vi.fn(async () => good())
    vi.stubGlobal('fetch', fetched)
    const { loadModel } = await import('../model')
    expect(new Uint8Array(await loadModel())).toEqual(new Uint8Array([1, 2, 3]))
    await loadModel()
    expect(fetched).toHaveBeenCalledTimes(1)
  })

  it('isn’t kept when it did not come: the next view asks again', async () => {
    const fetched = vi.fn(async () => good()).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(new Response('', { status: 503 }))
    vi.stubGlobal('fetch', fetched)
    const { loadModel } = await import('../model')
    await expect(loadModel()).rejects.toThrow('offline')
    await expect(loadModel()).rejects.toThrow('503')
    expect((await loadModel()).byteLength).toBe(3)
  })

  it('isn’t waited for without end', async () => {
    const fetched = vi.fn((_url: string, { signal }: RequestInit) => new Promise((_resolve, reject) => signal!.addEventListener('abort', () => reject(signal!.reason))))
    vi.stubGlobal('fetch', fetched)
    const { loadModel, MODEL_MS } = await import('../model')
    const asked = loadModel()
    const failed = expect(asked).rejects.toThrow('did not come within 30 s')
    await vi.waitFor(() => expect(fetched).toHaveBeenCalled())
    await vi.advanceTimersByTimeAsync(MODEL_MS + 10)
    await failed
  })
})
