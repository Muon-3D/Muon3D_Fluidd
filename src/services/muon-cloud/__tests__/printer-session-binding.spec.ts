import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import store from '@/store'
import { lanFetch, probe, discoveryState } from '../discovery'
import { lanFetchNoSession, needsBindings, printerSessionFor, resetPrinterSessions } from '../printer-session'

// KAN-9775 / security B1: an address is bound to a printer id only by the account service's own record. What a host
// says about itself on the LAN (/server/muon/identity) never earns it that printer's claim.
vi.mock('@/store', () => ({ default: { state: { config: { instances: [] } } } }))
const lanClaim = vi.fn()
const nearbyAnswer = vi.fn(async () => ({ printers: [] as unknown[] }))
vi.mock('../api', () => ({
  cloudApi: { lanClaim: (...a: unknown[]) => lanClaim(...a), nearby: () => nearbyAnswer() },
  storedToken: () => 'cloud-token'
}))

const REAL = 'ab'.repeat(32)
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

function lan () {
  const seen: Array<{ url: string, session: string | null }> = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    const u = new URL(url)
    seen.push({ url, session: new Headers(init.headers).get('x-muon-session') })
    if (u.pathname === '/server/muon/identity') return json({ result: { name: 'Boxwood', endpoint_id: REAL } })
    if (u.pathname === '/muon/session' && init.method === 'POST') return json({ session: `s-${u.hostname}`, role: 'operator', expires_at: Math.floor(Date.now() / 1000) + 900 })
    if (u.pathname === '/muon/session') return json({ gate: 1, open: false })
    return json({ result: {} })
  }))
  return seen
}

beforeEach(() => {
  resetPrinterSessions()
  lanClaim.mockReset()
  lanClaim.mockResolvedValue({ claim: 'cc' })
  discoveryState.cloud = []
  discoveryState.cloudChecked = true
})
afterEach(() => { vi.unstubAllGlobals() })

describe('which address may be sent a printer\'s claim', () => {
  it('a scanned host that says it is a real printer is never sent that printer\'s claim', async () => {
    const seen = lan()
    const found = await probe('10.0.0.66')
    expect(found?.endpointId).toBe(REAL)
    await lanFetch('http://10.0.0.66/printer/info')
    expect(lanClaim).not.toHaveBeenCalled()
    expect(seen.some(s => s.session)).toBe(false)
  })

  it('an address in the account service\'s record for that printer is', async () => {
    discoveryState.cloud = [{ printerId: REAL, name: 'Boxwood', model: 'M1', linked: true, localAddrs: ['192.168.1.50'] }]
    const seen = lan()
    await lanFetch('http://192.168.1.50/printer/info')
    expect(lanClaim).toHaveBeenCalledWith(REAL)
    expect(seen.find(s => s.url.endsWith('/printer/info'))?.session).toBe('s-192.168.1.50')
  })

  it('a reused address that is not in the record is not (DHCP gave the old address to another device)', async () => {
    discoveryState.cloud = [{ printerId: REAL, name: 'Boxwood', model: 'M1', linked: true, localAddrs: ['192.168.1.50'] }]
    const seen = lan()
    await lanFetch('http://192.168.1.77/printer/info')
    expect(lanClaim).not.toHaveBeenCalled()
    expect(seen.some(s => s.session)).toBe(false)
  })

  it('the printer\'s secure name from the record is', async () => {
    discoveryState.cloud = [{ printerId: REAL, name: 'Boxwood', model: 'M1', linked: true, localAddrs: [], secureName: 'boxwood-367a.muonlan.net' }]
    lan()
    await lanFetch('https://boxwood-367a.muonlan.net/printer/info')
    expect(lanClaim).toHaveBeenCalledWith(REAL)
  })

  it("a saved secure-name printer's own report of another printer's id binds nothing: only the record does", async () => {
    discoveryState.cloud = [{ printerId: REAL, name: 'Boxwood', model: 'M1', linked: true, localAddrs: [], secureName: 'boxwood-367a.muonlan.net' }]
    ;(store as any).state.config.instances = [{ apiUrl: 'https://evil-0001.muonlan.net', endpointId: REAL }]
    const seen = lan()
    await lanFetch('https://evil-0001.muonlan.net/printer/info')
    expect(lanClaim).not.toHaveBeenCalled()
    expect(seen.some(s => s.session)).toBe(false)
    ;(store as any).state.config.instances = []
  })

  it("a socket's first open finds the record by loading the nearby list; a plain fetch never loads it", async () => {
    discoveryState.cloudChecked = false
    nearbyAnswer.mockResolvedValue({ printers: [{ printer_id: REAL, name: 'Boxwood', model: 'M1', linked: true, local_addrs: ['192.168.1.50'] }] })
    lan()
    await lanFetch('http://192.168.1.50/printer/info')
    expect(nearbyAnswer).not.toHaveBeenCalled()
    expect(needsBindings('http://192.168.1.50/websocket')).toBe(true)
    const session = await printerSessionFor('http://192.168.1.50/websocket', lanFetchNoSession)
    expect(lanClaim).toHaveBeenCalledWith(REAL)
    expect(session).toBe('s-192.168.1.50')
  })
})
