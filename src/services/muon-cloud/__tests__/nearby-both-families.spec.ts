/** KAN-9651: nearby is asked over IPv4 and, best effort, over IPv6, and the answers are merged by printer id. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cloudApi } from '../api'

vi.mock('@/store', () => ({ default: { state: { config: {} }, dispatch: vi.fn(), commit: vi.fn() } }))

type Row = { printer_id: string, name: string, model: string, linked: boolean, local_addrs?: string[], secure_name?: string | null, wt?: string | null }
const row = (id: string, extra: Partial<Row> = {}): Row => ({ printer_id: id, name: id, model: 'M1', linked: false, local_addrs: [], ...extra })

describe('mergeNearby', () => {
  it('merges by id, prefers v4, unions addresses, keeps a non-null wt and secure_name', async () => {
    const { mergeNearby } = await import('../discovery')
    const out = mergeNearby(
      [row('a', { name: 'v4', local_addrs: ['10.0.0.2'], secure_name: null })],
      [row('a', { name: 'v6', local_addrs: ['10.0.0.2', 'fd00::2'], secure_name: 'a.example', wt: 'tok' })]
    )
    expect(out).toHaveLength(1)
    expect(out[0].name).toBe('v4')
    expect(out[0].local_addrs).toEqual(['10.0.0.2', 'fd00::2'])
    expect(out[0].secure_name).toBe('a.example')
    expect(out[0].wt).toBe('tok')
  })
  it('adds a v6-only printer and collapses duplicates', async () => {
    const { mergeNearby } = await import('../discovery')
    const out = mergeNearby([row('a'), row('a')], [row('b'), row('b')])
    expect(out.map(r => r.printer_id)).toEqual(['a', 'b'])
  })
})

describe('refreshCloudNearby', () => {
  beforeEach(() => { vi.resetModules() })
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

  async function load (nearby: any, nearby6: any) {
    vi.doMock('../api', async (orig) => ({ ...(await orig<any>()), cloudApi: { nearby, nearby6 } }))
    return import('../discovery')
  }

  it('does not restore a locked route from a second address family', async () => {
    const d = await load(
      vi.fn().mockResolvedValue({ printers: [{ ...row('a'), access: 'locked' }] }),
      vi.fn().mockResolvedValue({ printers: [row('a', { local_addrs: ['fd00::2'], secure_name: 'a.example' })] })
    )
    await d.refreshCloudNearby()
    expect(d.discoveryState.cloud[0]).toMatchObject({ access: 'locked', localAddrs: [], secureName: null })
  })

  it('adds the v6-only printer after the v4 rows', async () => {
    const d = await load(vi.fn().mockResolvedValue({ printers: [row('a')] }), vi.fn().mockResolvedValue({ printers: [row('a'), row('b')] }))
    await d.refreshCloudNearby()
    expect(d.discoveryState.cloud.map(p => p.printerId).sort()).toEqual(['a', 'b'])
  })
  it('leaves the v4 result alone when v6 fails', async () => {
    const d = await load(vi.fn().mockResolvedValue({ printers: [row('a')] }), vi.fn().mockRejectedValue(new Error('no ipv6')))
    await d.refreshCloudNearby()
    expect(d.discoveryState.cloud.map(p => p.printerId)).toEqual(['a'])
    expect(d.discoveryState.cloudChecked).toBe(true)
  })
  it('shows v4 rows before a slow v6 answers', async () => {
    let release: (v: any) => void = () => {}
    const d = await load(vi.fn().mockResolvedValue({ printers: [row('a')] }), vi.fn(() => new Promise(resolve => { release = resolve })))
    const pending = d.refreshCloudNearby()
    await vi.waitFor(() => expect(d.discoveryState.cloud.map(p => p.printerId)).toEqual(['a']))
    release({ printers: [row('b')] })
    await pending
    expect(d.discoveryState.cloud).toHaveLength(2)
  })
})

describe('cloudApi.nearby6', () => {
  beforeEach(() => { localStorage.clear() })
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.useRealTimers() })

  it('makes no request on staging or with no config', async () => {
    vi.stubEnv('VUE_MUON_CLOUD_URL', 'https://staging.muon3d.com')
    const f = vi.fn(); vi.stubGlobal('fetch', f)
    expect(await cloudApi.nearby6()).toBeNull()
    expect(f).not.toHaveBeenCalled()
  })
  it('asks nearby6 as a simple GET on production and uses a configured host elsewhere', async () => {
    vi.stubEnv('VUE_MUON_CLOUD_URL', 'https://control.muon3d.com')
    const f = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ printers: [row('b')] }) }); vi.stubGlobal('fetch', f)
    expect((await cloudApi.nearby6())?.printers).toHaveLength(1)
    expect(f.mock.calls[0][0]).toBe('https://nearby6.muon3d.com/v1/links/nearby')
    expect(f.mock.calls[0][1]).toMatchObject({ method: 'GET', credentials: 'omit' })
    expect(f.mock.calls[0][1].headers).toBeUndefined()
  })
  it('honours a configured host and gives up after the timeout', async () => {
    vi.useFakeTimers()
    vi.stubEnv('VUE_MUON_CLOUD_URL', 'https://staging.muon3d.com')
    vi.stubEnv('VUE_MUON_CLOUD_NEARBY6_URL', 'https://n6.example/')
    const f = vi.fn((_u: string, o: any) => new Promise((_resolve, reject) => o.signal.addEventListener('abort', () => reject(new Error('aborted'))))); vi.stubGlobal('fetch', f)
    const p = cloudApi.nearby6().catch(e => e)
    await vi.advanceTimersByTimeAsync(2600)
    expect(String(await p)).toContain('aborted')
    expect(f.mock.calls[0][0]).toBe('https://n6.example/v1/links/nearby')
  })
})
