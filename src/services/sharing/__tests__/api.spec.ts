import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cancelInvite, changeLevel, invite, LINK_DEFAULT, linkOff, linkOn, loadShares, loadSharing, removePerson, resendInvite } from '../api'
import type { PrinterInvite, PrinterShare } from '@/services/account/api'

const BASE = 'https://control.example.test'
const reply = (status: number, body: unknown) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })

const SHARE: PrinterShare = { id: 's1', printer_id: 'p1', email: 'sam@example.com', role: 'operator', ends_at: 1800000000, created_at: 1 }
const INVITE: PrinterInvite = { id: 'i1', printer_id: 'p1', email: 'workshop@example.com', role: 'operator', ends_at: null, created_at: 1 }

describe('the sharing adapter (KAN-9365)', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  const call = (n: number) => ({ url: fetchMock.mock.calls[n][0] as string, init: fetchMock.mock.calls[n][1] as RequestInit })

  beforeEach(() => {
    localStorage.clear()
    localStorage.setItem('muon.cloud.url', BASE)
    localStorage.setItem('muon.cloud.token', 'tok')
    fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    localStorage.clear()
  })

  it('reads shares, invites and links from the printer\'s three routes', async () => {
    fetchMock
      .mockResolvedValueOnce(reply(200, { shares: [SHARE] }))
      .mockResolvedValueOnce(reply(200, { invites: [INVITE] }))
      .mockResolvedValueOnce(reply(200, { links: [] }))
    const s = await loadSharing('p1')
    expect(fetchMock.mock.calls.map(c => c[0]).sort()).toEqual([`${BASE}/v1/printers/p1/invites`, `${BASE}/v1/printers/p1/links`, `${BASE}/v1/printers/p1/shares`])
    expect(s.shares).toEqual({ ok: true, value: [SHARE] })
    expect(s.invites).toEqual({ ok: true, value: [INVITE] })
    expect(s.links).toEqual({ ok: true, value: [] })
  })

  it('reports a route the console answers 404/405 for as unsupported, and keeps the others', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url.endsWith('/shares')) return reply(200, { shares: [SHARE] })
      if (url.endsWith('/invites')) return reply(404, '<html>not found</html>')
      return reply(405, '')
    })
    const s = await loadSharing('p1')
    expect(s.shares.ok).toBe(true)
    expect(s.invites).toMatchObject({ ok: false, unsupported: true })
    expect(s.links).toMatchObject({ ok: false, unsupported: true })
  })

  it('lists only the people with one GET, for an owner card', async () => {
    fetchMock.mockResolvedValueOnce(reply(200, { shares: [SHARE] }))
    expect(await loadShares('p1')).toEqual({ ok: true, value: [SHARE] })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(call(0).url).toBe(`${BASE}/v1/printers/p1/shares`)
    fetchMock.mockResolvedValueOnce(reply(501, ''))
    expect(await loadShares('p1')).toMatchObject({ ok: false, unsupported: true })
  })

  it('does not call a real refusal unsupported, and shows the console\'s words', async () => {
    fetchMock.mockImplementation(async () => reply(403, { error: 'only the owner can see who a printer is shared with' }))
    const s = await loadSharing('p1')
    expect(s.shares).toEqual({ ok: false, unsupported: false, message: 'Only the owner can see who a printer is shared with.' })
  })

  it('says it could not reach the service when the network is down', async () => {
    fetchMock.mockRejectedValue(new Error('offline'))
    const s = await loadSharing('p1')
    expect(s.shares).toMatchObject({ ok: false, unsupported: false })
  })

  it('invites by email with the level written as the console role', async () => {
    fetchMock.mockResolvedValueOnce(reply(200, { invite: INVITE }))
    expect((await invite('p1', ' workshop@example.com ', 'print')).ok).toBe(true)
    expect(call(0).url).toBe(`${BASE}/v1/printers/p1/invites`)
    expect(call(0).init.method).toBe('POST')
    expect(JSON.parse(call(0).init.body as string)).toEqual({ email: 'workshop@example.com', role: 'operator', ends_at: null })
    fetchMock.mockResolvedValueOnce(reply(200, { invite: INVITE }))
    await invite('p1', 'a@b.co', 'view')
    expect(JSON.parse(call(1).init.body as string).role).toBe('viewer')
  })

  it('never writes Can manage: the console has no such share role', async () => {
    const r = await invite('p1', 'a@b.co', 'manage')
    expect(r).toMatchObject({ ok: false, unsupported: true })
    expect((await changeLevel('p1', SHARE, 'manage')).ok).toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('resends with the same POST: same address, role and end', async () => {
    fetchMock.mockResolvedValueOnce(reply(200, { invite: INVITE }))
    await resendInvite('p1', INVITE)
    expect(JSON.parse(call(0).init.body as string)).toEqual({ email: 'workshop@example.com', role: 'operator', ends_at: null })
    expect(call(0).url).toBe(`${BASE}/v1/printers/p1/invites`)
  })

  it('changes a role by posting the share again with the new role, keeping its end date', async () => {
    fetchMock.mockResolvedValueOnce(reply(200, { share: { ...SHARE, role: 'viewer' } }))
    const r = await changeLevel('p1', SHARE, 'view')
    expect(r.ok && r.value.role).toBe('viewer')
    expect(call(0).url).toBe(`${BASE}/v1/printers/p1/shares`)
    expect(JSON.parse(call(0).init.body as string)).toEqual({ email: 'sam@example.com', role: 'viewer', ends_at: 1800000000 })
  })

  it('removes a person and cancels an invite with DELETE on their own routes', async () => {
    fetchMock.mockImplementation(async () => reply(200, { ok: true }))
    expect((await removePerson('p1', 's1')).ok).toBe(true)
    expect((await cancelInvite('p1', 'i1')).ok).toBe(true)
    expect(call(0)).toMatchObject({ url: `${BASE}/v1/printers/p1/shares/s1`, init: { method: 'DELETE' } })
    expect(call(1)).toMatchObject({ url: `${BASE}/v1/printers/p1/invites/i1`, init: { method: 'DELETE' } })
  })

  it('turns the link on with the safe default, and off by revoking every link', async () => {
    fetchMock.mockResolvedValueOnce(reply(200, { link: { id: 'l1', printer_id: 'p1', role: 'viewer', approve_each: true, max_uses: null, expires_at: null, created_at: 1 } }))
    expect((await linkOn('p1')).ok).toBe(true)
    expect(call(0).url).toBe(`${BASE}/v1/printers/p1/links`)
    expect(JSON.parse(call(0).init.body as string)).toEqual(LINK_DEFAULT)
    expect(LINK_DEFAULT).toMatchObject({ role: 'viewer', approve_each: true })

    fetchMock.mockImplementation(async () => reply(200, { ok: true }))
    const links = [{ id: 'l1' }, { id: 'l2' }] as never
    expect((await linkOff('p1', links)).ok).toBe(true)
    expect(fetchMock.mock.calls.slice(1).map(c => `${(c[1] as RequestInit).method} ${c[0]}`)).toEqual([`DELETE ${BASE}/v1/printers/p1/links/l1`, `DELETE ${BASE}/v1/printers/p1/links/l2`])
  })

  it('stops turning the link off at the first refusal, and says so', async () => {
    fetchMock.mockImplementation(async () => reply(403, { error: 'not yours' }))
    const r = await linkOff('p1', [{ id: 'l1' }, { id: 'l2' }] as never)
    expect(r).toMatchObject({ ok: false })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
