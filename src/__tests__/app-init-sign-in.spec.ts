/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { localSession } from '@/services/muon-cloud/local-session'
import { MANAGED_API_URL } from '@/services/muon-cloud/origin'
import { allowPlain, notePlainBy, plainChosen } from '@/services/muon-cloud/plain-choice'

// init.ts imports the store and the router, which are slow to load and not
// under test here. The store records what appInit tells it.
const fake = vi.hoisted(() => {
  const state = { config: { apiUrl: '' }, auth: { authenticated: false } }
  const commits: Array<[string, unknown]> = []
  return {
    state,
    commits,
    store: {
      state,
      commit: (name: string, payload: unknown) => {
        commits.push([name, payload])
        if (name === 'auth/setAuthenticated') state.auth.authenticated = payload as boolean
      },
      dispatch: async (name: string, payload?: any) => {
        if (name === 'reset') state.auth.authenticated = false
        if (name === 'config/onInitApiConfig') state.config.apiUrl = payload.apiUrl
      }
    }
  }
})
vi.mock('@/store', () => ({ default: fake.store }))
vi.mock('@/router', () => ({ default: { currentRoute: { path: '/', params: {} }, replace: vi.fn(async () => {}) } }))
vi.mock('@/services/printer-pages', () => ({
  activeSlug: () => null,
  correctAddress: vi.fn(),
  isActiveSlug: () => false,
  learnActiveIdentity: vi.fn(async () => null)
}))
vi.mock('@/aux_api/useAuxApi', () => ({ setAuxApiBasePath: vi.fn() }))
const http = vi.hoisted(() => ({
  serverDatabaseItemGet: vi.fn(),
  serverDatabaseItemPost: vi.fn(async () => ({})),
  defaults: { baseURL: '', headers: { common: {} } }
}))
vi.mock('@/api/httpClientActions', () => ({ httpClientActions: http }))

const { appInit } = await import('@/init')
const { deferred } = await import('@/services/muon-cloud/deferred-open')

const lan = { apiUrl: 'http://192.168.137.73', socketUrl: 'ws://192.168.137.73/websocket' }
const cloud = { apiUrl: MANAGED_API_URL, socketUrl: 'wss://muon-cloud.invalid/websocket' }
const HOST = { endpoints: [], blacklist: [], hosted: false, themePresets: [] }

function refusedWith (status: number) {
  return Object.assign(new Error(`Request failed with status code ${status}`), { isAxiosError: true, response: { status } })
}

beforeEach(() => {
  fake.commits.length = 0
  fake.state.auth.authenticated = false
  http.serverDatabaseItemGet.mockReset()
})

describe('appInit and the printer\'s own login', () => {
  it('does not take a printer still being opened for one that wants its login', async () => {
    // Through Muon3D the first answer takes seconds. Until it came, a reset
    // store read as "answered, not signed in", and the page went to the
    // login (Boxwood, 14 Oct 2026).
    let answer!: (value: unknown) => void
    http.serverDatabaseItemGet.mockReturnValue(new Promise(resolve => { answer = resolve }))
    const loading = appInit(cloud, HOST as never)
    await vi.waitFor(() => expect(http.serverDatabaseItemGet).toHaveBeenCalled())

    expect(fake.state.auth.authenticated).toBe(true)

    answer({ data: { result: { value: {} } } })
    await loading
    expect(fake.state.auth.authenticated).toBe(true)
  })

  // KAN-12536: the printer's own address carries no Muon3D session, so its 403 is not "no access".
  it('an anonymous local 403 is handed to the caller as a local refusal and never as "no access"', async () => {
    localSession.refused = { apiUrl: lan.apiUrl, printerId: null }
    http.serverDatabaseItemGet.mockRejectedValueOnce(refusedWith(403))
    const config = await appInit(lan, HOST as never)
    expect(config.localRefusal).toBe(true)
    expect(config.apiConnected).toBe(false)
    expect(localSession.refused).toBeNull()
  })

  it('a policy-words refusal at the printer\'s own address is the same', async () => {
    http.serverDatabaseItemGet.mockRejectedValueOnce(Object.assign(new Error('muon-link policy refused `server.database`: not on the remote allowlist'), { isAxiosError: true, response: { status: 403 } }))
    const config = await appInit(lan, HOST as never)
    expect(config.localRefusal).toBe(true)
    expect(localSession.refused).toBeNull()
  })

  it.each(['origin_not_allowed', 'claim_rejected'])('the gate\'s %s 403 is no refusal of this person at all', async code => {
    http.serverDatabaseItemGet.mockRejectedValueOnce(Object.assign(new Error('Request failed with status code 403'), { isAxiosError: true, response: { status: 403, data: { error: code } } }))
    const config = await appInit(lan, HOST as never)
    expect(config.localRefusal).toBe(false)
    expect(config.apiConnected).toBe(false)
    expect(localSession.refused).toBeNull()
  })

  it('a network error is unreachable, not a refusal', async () => {
    http.serverDatabaseItemGet.mockRejectedValueOnce(Object.assign(new Error('Network Error'), { isAxiosError: true }))
    const config = await appInit(lan, HOST as never)
    expect(config.localRefusal).toBe(false)
    expect(config.apiConnected).toBe(false)
    expect(localSession.refused).toBeNull()
  })

  it('a 403 over the cloud (the account route) is not a local refusal either, and does not touch the connecting screen', async () => {
    http.serverDatabaseItemGet.mockRejectedValueOnce(refusedWith(403))
    const config = await appInit(cloud, HOST as never)
    expect(config.localRefusal).toBe(false)
    expect(localSession.refused).toBeNull()
  })

  it('a new attempt clears a refusal an earlier open of the account route recorded', async () => {
    localSession.refused = { apiUrl: lan.apiUrl, printerId: 'newt' }
    http.serverDatabaseItemGet.mockResolvedValueOnce({ data: { result: { value: {} } } })
    await appInit(lan, HOST as never)
    expect(localSession.refused).toBeNull()
  })

  it('still signs out when a printer on the network answers 401', async () => {
    http.serverDatabaseItemGet.mockRejectedValue(refusedWith(401))
    const config = await appInit(lan, HOST as never)

    expect(config.apiAuthenticated).toBe(false)
    expect(fake.state.auth.authenticated).toBe(false)
  })

  it('never asks for Moonraker\'s login over the cloud, even on a 401', async () => {
    http.serverDatabaseItemGet.mockRejectedValue(refusedWith(401))
    const config = await appInit(cloud, HOST as never)

    expect(config.apiAuthenticated).toBe(true)
    expect(fake.commits).not.toContainEqual(['auth/setAuthenticated', false])
  })
})

// KAN-12763: what a load says about the printer the page could not start on, and about an old choice of the plain address.
describe('appInit after a secure name did not answer', () => {
  const entry = { name: 'Newt', apiUrl: 'https://zjojhyrfupejxhzzjsuw.muonlan.net', socketUrl: 'wss://x/websocket', active: true, endpointId: 'ead9ead9' }

  it('drops the deferred printer once a real address is loaded, and keeps it on an empty one', async () => {
    http.serverDatabaseItemGet.mockResolvedValue({ data: { result: { value: {} } } })
    deferred.printer = entry
    await appInit({ apiUrl: '', socketUrl: '' }, HOST as never)
    expect(deferred.printer).toBe(entry)
    await appInit(lan, HOST as never)
    expect(deferred.printer).toBeNull()
  })

  it('a start on the name ends the choice of the plain address, also where the printer asks for a password', async () => {
    localStorage.setItem('muonByAddress', JSON.stringify({ ead9ead9: '192.168.1.20' }))
    allowPlain('ead9ead9')
    allowPlain('host 192.168.1.20')
    notePlainBy('host 192.168.1.20', 'ead9ead9')
    http.serverDatabaseItemGet.mockRejectedValueOnce(refusedWith(401))
    const config = await appInit(entry, HOST as never)
    expect(config.apiAuthenticated).toBe(false)
    expect(localStorage.getItem('muonByAddress')).toBe('{}')
    expect(plainChosen('ead9ead9')).toBe(false)
    expect(plainChosen('host 192.168.1.20')).toBe(false)
    localStorage.clear()
  })
})
