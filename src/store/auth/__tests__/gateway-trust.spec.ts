import { beforeEach, describe, expect, it, vi } from 'vitest'
import { actions } from '../actions'
import { isGatewayApi, MANAGED_API_URL } from '@/services/muon-cloud/origin'

const http = vi.hoisted(() => ({
  accessCurrentUserGet: vi.fn(),
  accessUsersListGet: vi.fn(),
  accessApiKeyGet: vi.fn(),
  defaults: { headers: { common: {} } }
}))
vi.mock('@/api/httpClientActions', () => ({ httpClientActions: http }))
const router = vi.hoisted(() => ({ currentRoute: { path: '/boxwood-367a' }, push: vi.fn() }))
vi.mock('@/router', () => ({ default: router }))

const ctx = (apiUrl: string, muonLink?: boolean) => ({
  commit: vi.fn(),
  dispatch: vi.fn(),
  rootGetters: { 'config/getTokenKeys': { 'user-token': 'u' } },
  rootState: { config: { apiUrl, hostConfig: { muonLink } } }
})

beforeEach(() => vi.clearAllMocks())

describe('muon-link gateway mode', () => {
  it('names the cloud placeholder and a bridge-served page, but not a LAN printer', () => {
    expect(isGatewayApi(MANAGED_API_URL)).toBe(true)
    expect(isGatewayApi('http://127.0.0.1:7126', { muonLink: true })).toBe(true)
    expect(isGatewayApi('http://127.0.0.1:7126', { muonLink: false })).toBe(false)
    expect(isGatewayApi('http://192.168.1.153', {})).toBe(false)
  })

  it.each([['init'], ['checkTrust'], ['logout']])('%s never calls /access/* on a bridge-served page', async (name) => {
    const c = ctx('http://127.0.0.1:7126', true)
    await (actions[name] as (c: object) => Promise<void>)(c)
    expect(http.accessCurrentUserGet).not.toHaveBeenCalled()
    expect(http.accessUsersListGet).not.toHaveBeenCalled()
    expect(http.accessApiKeyGet).not.toHaveBeenCalled()
    expect(c.dispatch).not.toHaveBeenCalled()
  })

  it('checkTrust still checks a LAN printer', async () => {
    http.accessCurrentUserGet.mockRejectedValue(new Error('401'))
    const c = ctx('http://192.168.1.153')
    await (actions.checkTrust as (c: object) => Promise<void>)(c)
    expect(http.accessCurrentUserGet).toHaveBeenCalledOnce()
    expect(c.dispatch).toHaveBeenCalledWith('logout')
  })
})
