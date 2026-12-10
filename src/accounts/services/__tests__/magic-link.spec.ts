import { afterEach, expect, it, vi } from 'vitest'
import { linkStatus, redeemCode, requestLink } from '../magic-link'

afterEach(() => { vi.unstubAllGlobals() })

function stub (status: number, body: unknown, contentType = 'application/json') {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': contentType } }))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

it('requests a link with only the fields it has and keeps the poll proof in memory', async () => {
  const fetchMock = stub(202, { ok: true, request_id: 'r1', poll_proof: 'p1' })
  expect(await requestLink('a@b.co', null, undefined)).toEqual({ requestId: 'r1', pollProof: 'p1' })
  expect(JSON.parse((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string)).toEqual({ email: 'a@b.co' })
  await requestLink('a@b.co', 'fluidd', '/authorize?client_id=fluidd')
  expect(JSON.parse((fetchMock.mock.calls[1] as unknown as [string, RequestInit])[1].body as string)).toEqual({
    email: 'a@b.co', client_id: 'fluidd', continue: '/authorize?client_id=fluidd'
  })
})

it('turns a 403 with an mfa_token into an mfa answer and rethrows other failures', async () => {
  stub(403, { error: 'two-step', mfa_required: true, mfa_token: 'm1' })
  expect(await redeemCode('r1', '123456')).toEqual({ kind: 'mfa', token: 'm1' })
  stub(401, { type: 'x', title: 't', status: 401, code: 'code_invalid', detail: 'd' }, 'application/problem+json')
  await expect(redeemCode('r1', '000000')).rejects.toMatchObject({ status: 401, code: 'code_invalid' })
})

it('sends the poll proof with the code, so the console may say why it failed', async () => {
  const fetchMock = stub(403, { error: 'two-step', mfa_required: true, mfa_token: 'm1' })
  await redeemCode('r1', '123456', 'p1')
  const init = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1]
  expect((init.headers as Record<string, string>)['Muon-Poll-Proof']).toBe('p1')
  expect((init.headers as Record<string, string>)['Content-Type']).toBe('application/json')
  await redeemCode('r1', '123456')
  const bare = (fetchMock.mock.calls[1] as unknown as [string, RequestInit])[1]
  expect((bare.headers as Record<string, string>)['Muon-Poll-Proof']).toBeUndefined()
})

it('sends the poll proof as a header and the request id in the query', async () => {
  const fetchMock = stub(200, { state: 'used' })
  expect(await linkStatus({ requestId: 'a b', pollProof: 'p1' })).toBe('used')
  const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
  expect(url).toBe('/v1/auth/magic-link/status?request=a%20b')
  expect((init.headers as Record<string, string>)['Muon-Poll-Proof']).toBe('p1')
})
