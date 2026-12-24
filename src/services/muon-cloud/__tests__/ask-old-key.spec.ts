import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ASK_OLD_KEY_MS, oldKeyAnswers } from '../ask-old-key'
import type { DirectoryEntry } from '../directory'
import { cloudState } from '../state'

// KAN-13412: before a "Yes" writes anything, the old key itself is asked, over ways that only its printer can answer.
const OLD = 'e5cae5ca'.repeat(8)
const NEW = '1a2b1a2b'.repeat(8)
const NAME = 'abcdefghijklmnopqrst.muonlan.net'

const net = vi.hoisted(() => ({ lan: vi.fn(), dial: vi.fn(), account: vi.fn(), refresh: vi.fn(), cloud: [] as Array<{ printerId: string }> }))
vi.mock('../discovery', () => ({ discoveryState: net, lanFetch: net.lan, refreshCloudNearby: async () => {} }))
vi.mock('../state', () => ({ cloudState: { printers: [] }, cloudPrinterConnection: net.account, refreshPrinters: net.refresh }))
vi.mock('../wt-route', () => ({ dialLanPrinter: net.dial, realWtDeps: {}, wtTargetById: () => ({ addrs: ['192.168.1.5'] }) }))
vi.mock('../saved-address', () => ({ savedSecureName: (saved: Array<{ apiUrl: string }>) => saved[0]?.apiUrl.startsWith('https:') ? new URL(saved[0].apiUrl).hostname : null }))

type Way = [string, () => void]
const older = (o: object = {}) => ({ key: 'old', endpointId: OLD, name: 'Maple · E5CA', saved: [{ name: 'Maple', apiUrl: `https://${NAME}` }], ...o }) as unknown as DirectoryEntry
const says = (id: string, status = 200) => new Response(JSON.stringify({ result: { endpoint_id: id } }), { status })

beforeEach(() => {
  vi.useFakeTimers()
  net.cloud = []
  cloudState.printers = []
  net.lan.mockReset().mockRejectedValue(new TypeError('Failed to fetch'))
  net.dial.mockReset().mockResolvedValue(null)
  net.account.mockReset().mockRejectedValue(new Error('offline'))
  net.refresh.mockReset().mockResolvedValue(undefined)
})
afterEach(() => { vi.useRealTimers() })

describe('whether the old key still answers', () => {
  it('no, where every way of its own is silent', async () => {
    await expect(oldKeyAnswers(older({ cloud: { id: OLD } }))).resolves.toBe(false)
  })

  it.each<Way>([
    ['at its secure name', () => net.lan.mockResolvedValue(says(OLD))],
    ['locked at its secure name', () => net.lan.mockResolvedValue(says('', 401))],
    ['over WebTransport', () => net.dial.mockResolvedValue({ close: vi.fn() })],
    ['in the nearby list, read again', () => { net.cloud = [{ printerId: OLD }] }],
    ['online in the account', () => { cloudState.printers = [{ id: OLD, online: true }] as never }],
    ['through Muon3D', () => net.account.mockResolvedValue({ fetch: async () => says(OLD) })]
  ])('yes, %s', async (_, there) => {
    there()
    await expect(oldKeyAnswers(older({ cloud: { id: OLD } }))).resolves.toBe(true)
  })

  it('another printer’s answer is none of its own', async () => {
    net.lan.mockResolvedValue(says(NEW))
    await expect(oldKeyAnswers(older())).resolves.toBe(false)
  })

  it('never asks a plain address, nor an account that does not hold it', async () => {
    await oldKeyAnswers(older({ saved: [{ name: 'Maple', apiUrl: 'http://192.168.1.5' }] }))
    expect(net.lan).not.toHaveBeenCalled()
    expect(net.account).not.toHaveBeenCalled()
  })

  it('waits three seconds at most', async () => {
    net.dial.mockReturnValue(new Promise(() => {}))
    const end = vi.fn()
    oldKeyAnswers(older()).then(end)
    await vi.advanceTimersByTimeAsync(ASK_OLD_KEY_MS - 10)
    expect(end).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(20)
    expect(end).toHaveBeenCalledWith(false)
  })
})
