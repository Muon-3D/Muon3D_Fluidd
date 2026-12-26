import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import TypedCommandsMixin from '../typed-commands'
import { cloudState } from '@/services/muon-cloud/state'
import { MANAGED_API_URL } from '@/services/muon-cloud/origin'
import { printerTransportBinding } from '@/services/managed-session/httpTransportBinding'
import { CHECKING_RIGHTS, checkingRightsFor, followGrantedRole, grantedRoleFor, grantedRoleOf, type FollowedRights } from '@/services/muon-ble/granted-role'

// KAN-4309 (Jack's D-166): an Open printer's Operator guest over Bluetooth may command it; nobody else gains anything.
const route = vi.hoisted(() => ({ label: 'Via Bluetooth' }))
vi.mock('@/services/muon-ble/link', async importOriginal => ({
  ...await importOriginal<typeof import('@/services/muon-ble/link')>(),
  remoteRouteLabel: () => route.label
}))

const ID = '5c7d1e22'.repeat(8)
const available = (TypedCommandsMixin as unknown as { options: { computed: { commandControlAvailable: { get: (this: unknown) => boolean }, noControlReason: { get: (this: unknown) => string } } } }).options.computed.commandControlAvailable.get
const reason = (TypedCommandsMixin as unknown as { options: { computed: { noControlReason: { get: (this: unknown) => string } } } }).options.computed.noControlReason.get

const ctx = (apiUrl = MANAGED_API_URL) => ({ socketConnected: true, apiConnected: true, authenticated: true, $store: { state: { config: { apiUrl } } } })
const reply = (body: unknown, status = 200) => async () => new Response(JSON.stringify(body), { status })
const held = (role?: 'operator' | 'viewer') => ({ id: ID, name: 'Alder', model: 'M1', version: '1', linked_at: 1, last_seen: 1, online: true, online_since: null, role })

let rights: FollowedRights | null = null
/** What the printer has said once it has answered; null for a no. */
const readRights = async (fetchPath: (path: string) => Promise<Response>) => {
  rights?.stop()
  let failed = false
  rights = followGrantedRole(ID, path => fetchPath(path).catch(error => { failed = true; throw error }))
  // Until the printer's word is taken (no longer checking), or the read has failed and is to be asked again (KAN-13965).
  await vi.waitFor(() => expect(failed || !checkingRightsFor(ID)).toBe(true), { timeout: 10_000, interval: 10 })
  return grantedRoleFor(ID)
}

beforeEach(() => {
  route.label = 'Via Bluetooth'
  printerTransportBinding.remote = true
  cloudState.printers = []
  cloudState.activePrinterId = ID
})
afterEach(() => {
  rights?.stop()
  rights = null
  cloudState.printers = []
  cloudState.activePrinterId = null
  printerTransportBinding.remote = false
})

describe('what an Open printer grants (D-166)', () => {
  it('grants Operator only to the exact entry "open"', () => {
    expect(grantedRoleOf({ entry: 'open' })).toBe('operator')
    expect(grantedRoleOf({ entry: 'protected' })).toBeNull()
    expect(grantedRoleOf({ accepting: false })).toBeNull()
    expect(grantedRoleOf(null)).toBeNull()
  })
  it('never goes above Operator, and an unknown role grants nothing', () => {
    expect(grantedRoleOf({ entry: 'open', role: 'viewer' })).toBe('viewer')
    expect(grantedRoleOf({ entry: 'open', role: 'owner' })).toBeNull()
  })
  it('records nothing from a refused, failed or protected answer', async () => {
    expect(await readRights(reply({ entry: 'protected' }))).toBeNull()
    expect(await readRights(reply({ entry: 'open' }, 403))).toBeNull()
    expect(await readRights(async () => { throw new Error('gone') })).toBeNull()
  })
})

describe('commandControlAvailable', () => {
  it('is on for an Open printer that granted Operator, over Bluetooth, with no account entry', async () => {
    await readRights(reply({ entry: 'open' }))
    expect(available.call(ctx())).toBe(true)
  })
  it('stays off for a protected printer the person is not admitted to', async () => {
    await readRights(reply({ entry: 'protected' }))
    expect(available.call(ctx())).toBe(false)
  })
  it('stays off with nothing recorded', () => {
    expect(available.call(ctx())).toBe(false)
  })
  it('stays off when the grant was only a viewer', async () => {
    await readRights(reply({ entry: 'open', role: 'viewer' }))
    expect(available.call(ctx())).toBe(false)
  })
  it('is not widened onto the cloud relay', async () => {
    await readRights(reply({ entry: 'open' }))
    route.label = 'Over the cloud'
    expect(available.call(ctx())).toBe(false)
    route.label = 'Bluetooth dropped'
    expect(available.call(ctx())).toBe(false)
  })
  it('leaves an account printer to its own role, whatever Bluetooth was granted', async () => {
    await readRights(reply({ entry: 'open' }))
    cloudState.printers = [held('viewer')]
    expect(available.call(ctx())).toBe(false)
    cloudState.printers = [held()]
    expect(available.call(ctx())).toBe(false)
    cloudState.printers = [held('operator')]
    expect(available.call(ctx())).toBe(true)
  })
  it('keeps its other conditions: not connected is off, and LAN is unchanged', async () => {
    await readRights(reply({ entry: 'open' }))
    expect(available.call({ ...ctx(), socketConnected: false })).toBe(false)
    printerTransportBinding.remote = false
    expect(available.call(ctx('http://192.0.2.9:7125'))).toBe(true)
  })

  // KAN-12957: not known yet is not a no.
  it('says it is checking until the printer has answered, then why not, or nothing', async () => {
    let answer!: (r: Response) => void
    // No answer yet, so there is nothing to wait for.
    rights?.stop()
    rights = followGrantedRole(ID, () => new Promise<Response>(resolve => { answer = resolve }))
    expect(checkingRightsFor(ID)).toBe(true)
    expect(available.call(ctx())).toBe(false)
    expect(reason.call(ctx())).toBe(CHECKING_RIGHTS)
    answer(new Response(JSON.stringify({ entry: 'open' })))
    await vi.waitFor(() => expect(available.call(ctx())).toBe(true), { timeout: 10_000, interval: 10 })

    await readRights(reply({ entry: 'protected' }))
    expect(available.call(ctx())).toBe(false)
    expect(reason.call(ctx())).toBe('Connect to a printer you can control first.')
  })
})
