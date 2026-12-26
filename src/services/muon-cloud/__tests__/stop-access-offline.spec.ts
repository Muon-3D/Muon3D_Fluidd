/** @vitest-environment node */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { accessForStop, cloudState } from '../state'
import { cloudApi } from '../api'

vi.mock('../iroh', () => ({ browserEndpoint: vi.fn(async () => ({ endpointId: () => 'e'.repeat(64) })), forgetBrowserKey: vi.fn(), IrohPrinter: class {} }))

describe('a stop and the list saying "offline" (KAN-12733)', () => {
  afterEach(() => {
    cloudState.printers = []
    cloudState.config = null
    vi.restoreAllMocks()
  })

  it('asks Muon3D all the same: the list may be out of date', async () => {
    cloudState.config = { relay_url: 'https://relay.test' } as never
    cloudState.endpointId = 'e'.repeat(64)
    cloudState.printers = [{ id: 'p1', name: 'Hazel', online: false, last_seen: 0 } as never]
    const access = vi.spyOn(cloudApi, 'access').mockResolvedValue({ relay_url: 'https://relay.test' } as never)
    await expect(accessForStop('p1', new AbortController().signal)).resolves.toMatchObject({ relay_url: 'https://relay.test' })
    // KAN-14048: the stop's ask also says to renew the sign-in at once.
    expect(access).toHaveBeenCalledWith('p1', { renewNow: true })
  })
})
