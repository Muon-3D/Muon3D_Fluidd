import { onlyWhileOpen, openConnectionKey } from '../watched-printer'
import { cloudState } from '@/services/muon-cloud/state'
import { describe, expect, it, vi } from 'vitest'
import { MANAGED_API_URL, WT_API_URL } from '@/services/muon-cloud/origin'
import { linkUpdateUrl, notOfferedLine, routeOf, updateHttp, updateWayOf } from '../route'

const LOCAL = 'http://hazel.local'

/** A printer's answers by path: `paths` is the list it has; any other is what `missing` says. */
function printer (paths: string[], missing: { status: number, data?: unknown }) {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const answer = (url: string, ..._rest: unknown[]) => paths.includes(url) ? { status: 200, data: { result: { ok: true, url } } } : missing
  return {
    get: vi.fn(async (url: string, ...rest: unknown[]) => answer(url, ...rest)),
    post: vi.fn(async (url: string, ...rest: unknown[]) => answer(url, ...rest))
  }
}

const OLD = ['/muon-link/update/status', '/muon-link/update/install', '/muon-link/update/presence']
const NEW = [...OLD, '/muon-link/update/history', '/muon-link/update/auto_install', '/muon-link/update/check']

/** What muon-link answers over WebTransport today for any /muon-link/ route: its own refusal, naming no knob and no role. */
const WT_TODAY = { status: 403, data: { error: 'forbidden', message: 'not served here' } }
const NO_ROUTE = { status: 404, data: { error: 'not_found' } }

describe('which way', () => {
  it('reads the way from the address Control was given', () => {
    expect(updateWayOf(LOCAL)).toBe('plain')
    expect(updateWayOf(MANAGED_API_URL)).toBe('managed')
    expect(updateWayOf(WT_API_URL)).toBe('wt')
    expect(updateWayOf(undefined)).toBe('plain')
  })
  it('names a route only from the printer\'s own update paths', () => {
    expect(routeOf('GET', '/server/aux/update/status')).toBe('status')
    expect(routeOf('post', '/server/aux/update/install')).toBe('install')
    expect(routeOf('POST', '/server/aux/update/auto_install')).toBe('auto_install')
    expect(routeOf('POST', '/server/aux/update/status')).toBeNull()
    expect(routeOf('GET', '/server/aux/wifi/scan')).toBeNull()
    expect(routeOf('GET', '/muon-link/update/status')).toBeNull()
  })
})

describe('plain local HTTP stays exactly as it was', () => {
  it('passes every call on unchanged, to the printer\'s own path, with the caller\'s own config', async () => {
    const http = printer(['/server/aux/update/status'], NO_ROUTE)
    const api = updateHttp(http, LOCAL, 'Hazel')
    const config = { validateStatus: () => true }
    expect(await api.get('/server/aux/update/status', config)).toEqual({ status: 200, data: { result: { ok: true, url: '/server/aux/update/status' } } })
    expect(http.get).toHaveBeenCalledWith('/server/aux/update/status', config)
    await api.post('/server/aux/update/install', { challenge_id: 'c1' }, config)
    expect(http.post).toHaveBeenCalledWith('/server/aux/update/install', { challenge_id: 'c1' }, config)
  })
  it('a 404 there is just a 404: no "not offered" line, so the socket fallback still works', async () => {
    const api = updateHttp(printer([], NO_ROUTE), LOCAL, 'Hazel')
    const r = await api.post('/server/aux/update/install', {})
    expect(r.status).toBe(404)
    expect(r.notOffered).toBeUndefined()
  })
  it('Check now there is the socket call, and sends nothing', async () => {
    const http = printer([], NO_ROUTE)
    const socket = vi.fn()
    await updateHttp(http, LOCAL, 'Hazel').check(socket)
    expect(socket).toHaveBeenCalledOnce()
    expect(http.get).not.toHaveBeenCalled()
    expect(http.post).not.toHaveBeenCalled()
  })
})

const CALLS = [
  ['status', (api: ReturnType<typeof updateHttp>) => api.get('/server/aux/update/status'), '/muon-link/update/status'],
  ['install', (api: ReturnType<typeof updateHttp>) => api.post('/server/aux/update/install', {}), '/muon-link/update/install'],
  ['presence read', (api: ReturnType<typeof updateHttp>) => api.get('/server/aux/update/presence'), '/muon-link/update/presence'],
  ['presence set', (api: ReturnType<typeof updateHttp>) => api.post('/server/aux/update/presence', { required: true }), '/muon-link/update/presence']
] as const
const NEWER = [
  ['history', (api: ReturnType<typeof updateHttp>) => api.get('/server/aux/update/history'), '/muon-link/update/history'],
  ['auto_install read', (api: ReturnType<typeof updateHttp>) => api.get('/server/aux/update/auto_install'), '/muon-link/update/auto_install'],
  ['auto_install set', (api: ReturnType<typeof updateHttp>) => api.post('/server/aux/update/auto_install', { enabled: true }), '/muon-link/update/auto_install'],
  ['check', (api: ReturnType<typeof updateHttp>) => api.check(() => undefined), '/muon-link/update/check']
] as const

describe.each([['Bluetooth or Muon3D', MANAGED_API_URL, NO_ROUTE], ['WebTransport', WT_API_URL, WT_TODAY]] as const)('over %s', (_name, apiUrl, missing) => {
  it.each([...CALLS, ...NEWER])('%s goes to the muon-link route, never /server/aux, on a printer that has it', async (_what, call, link) => {
    const http = printer(NEW, missing)
    const r = await call(updateHttp(http, apiUrl, 'Hazel'))
    expect(r.notOffered).toBeUndefined()
    expect(r.status).toBe(200)
    const sent = [...http.get.mock.calls, ...http.post.mock.calls].map(c => c[0])
    expect(sent).toEqual([link])
  })
  it.each(CALLS)('%s works on a printer from before the newer routes', async (_what, call) => {
    const r = await call(updateHttp(printer(OLD, missing), apiUrl, 'Hazel'))
    expect(r.notOffered).toBeUndefined()
    expect(r.status).toBe(200)
  })
  it.each(NEWER)('%s on an older printer says "needs a newer version", in one line', async (what, call) => {
    const r = await call(updateHttp(printer(OLD, missing), apiUrl, 'Hazel'))
    expect(r.notOffered?.why).toBe('version')
    expect(r.notOffered?.line).toMatch(/ needs? a newer version on Hazel\.$/)
    expect(r.notOffered?.line).not.toMatch(/up to date/i)
    if (what === 'check') expect(r.notOffered?.line).toBe('Check now needs a newer version on Hazel.')
  })
  it('sends nothing to the printer\'s /server/aux path', async () => {
    const http = printer([], missing)
    const api = updateHttp(http, apiUrl, 'Hazel')
    await api.get('/server/aux/update/status')
    await api.post('/server/aux/update/install', {})
    for (const [url] of [...http.get.mock.calls, ...http.post.mock.calls]) expect(url).not.toContain('/server/aux')
  })
})

describe('over WebTransport, as the printer answers today', () => {
  it('every update route is "not offered by this version": status, install, presence', async () => {
    const api = updateHttp(printer([], WT_TODAY), WT_API_URL, 'Hazel')
    expect((await api.get('/server/aux/update/status')).notOffered?.line).toBe('Update details need a newer version on Hazel.')
    expect((await api.post('/server/aux/update/install', {})).notOffered?.line).toBe('Installing from here needs a newer version on Hazel.')
  })
  it('presence is never to be offered there, so it does not say "newer version"', async () => {
    const r = await updateHttp(printer([], WT_TODAY), WT_API_URL, 'Hazel').get('/server/aux/update/presence')
    expect(r.notOffered?.why).toBe('way')
    expect(r.notOffered?.line).toBe("The press-the-knob setting can't be changed over this connection. Do it at the printer, or open Muon3D Print at its own address.")
  })
  it('a refusal that names who may is a refusal for this person, not "not offered"', async () => {
    const refusal = { status: 403, data: { detail: { code: 'permission_restricted', knob: 'update_install', required: 'owner', allowed: ['owner'], message: 'Only the owner.' } } }
    const r = await updateHttp(printer([], refusal), WT_API_URL, 'Hazel').post('/server/aux/update/install', {})
    expect(r.notOffered).toBeUndefined()
    expect(r.status).toBe(403)
  })
})

describe('the three problems stay apart over Bluetooth and Muon3D', () => {
  it('a 403 is a refusal for this person, the printer\'s own words passed on', async () => {
    const refusal = { status: 403, data: { detail: { code: 'permission_restricted', required: 'owner', allowed: ['owner'], message: 'Only the owner.' } } }
    const r = await updateHttp(printer([], refusal), MANAGED_API_URL, 'Hazel').post('/server/aux/update/install', {})
    expect(r.notOffered).toBeUndefined()
    expect(r).toEqual({ status: 403, data: refusal.data })
  })
  it('even a bare 403 is a refusal there, not "not offered": only WebTransport has that stand-in', async () => {
    const r = await updateHttp(printer([], { status: 403, data: { error: 'forbidden' } }), MANAGED_API_URL, 'Hazel').get('/server/aux/update/status')
    expect(r.notOffered).toBeUndefined()
    expect(r.status).toBe(403)
  })
  it('a printer that does not answer throws, as before', async () => {
    const http = { get: vi.fn().mockRejectedValue(new Error('timeout')), post: vi.fn() }
    await expect(updateHttp(http, MANAGED_API_URL, 'Hazel').get('/server/aux/update/status')).rejects.toThrow('timeout')
  })
  it('a 502 comes back as it is, for the caller to call "not answering"', async () => {
    const r = await updateHttp(printer([], { status: 502 }), MANAGED_API_URL, 'Hazel').get('/server/aux/update/status')
    expect(r).toEqual({ status: 502 })
  })
  it('asks for the answer whatever its status, so a 404 reaches the line instead of throwing', async () => {
    const http = printer([], NO_ROUTE)
    await updateHttp(http, MANAGED_API_URL, 'Hazel').get('/server/aux/update/history', { timeout: 5000 })
    const config = http.get.mock.calls[0][1] as { validateStatus: (s: number) => boolean, timeout: number }
    expect(config.validateStatus(404)).toBe(true)
    expect(config.timeout).toBe(5000)
  })
  it('Check now is POST /muon-link/update/check with no body, and the socket is not used', async () => {
    const http = printer(NEW, NO_ROUTE)
    const socket = vi.fn()
    const r = await updateHttp(http, MANAGED_API_URL, 'Hazel').check(socket)
    expect(r.status).toBe(200)
    expect(http.post).toHaveBeenCalledWith(linkUpdateUrl('check'), undefined, expect.any(Object))
    expect(socket).not.toHaveBeenCalled()
  })
  it('the lines', () => {
    expect(notOfferedLine('history', 'version', 'Hazel')).toBe('The full update history needs a newer version on Hazel.')
    expect(notOfferedLine('auto_install', 'version', 'Hazel')).toBe('Automatic updates need a newer version on Hazel.')
  })

  describe('queued on A, connected to B, over the managed address (KAN-13153)', () => {
    const MANAGED = 'https://muon-cloud.invalid'
    const run = async (guarded: boolean) => {
      cloudState.activePrinterId = 'printer-a'
      const client = { get: vi.fn(async () => ({ status: 200 })), post: vi.fn<unknown[], Promise<{ status: number }>>(async () => ({ status: 200 })) }
      const watched = openConnectionKey(MANAGED)
      const base = guarded ? onlyWhileOpen(() => client, () => openConnectionKey(MANAGED) === watched) : client
      const http = updateHttp(base, MANAGED, 'Walnut')
      cloudState.activePrinterId = 'printer-b' // the same placeholder address, another printer
      await http.post('/server/aux/update/install', {}).catch(() => undefined)
      cloudState.activePrinterId = null
      return client.post.mock.calls.filter(c => c[0] === '/muon-link/update/install').length
    }
    it('sends nothing on /muon-link/update/install', async () => {
      expect(await run(true)).toBe(0)
    })
    it('would send it to B on the page client without the check', async () => {
      expect(await run(false)).toBe(1)
    })
  })
})
