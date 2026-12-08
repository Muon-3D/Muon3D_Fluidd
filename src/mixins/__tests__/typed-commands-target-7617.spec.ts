import { afterEach, describe, expect, it } from 'vitest'
import TypedCommandsMixin from '../typed-commands'
import { cloudState } from '@/services/muon-cloud/state'
import { printerIdentity } from '@/services/printer-identity'

const target = (apiUrl: string, instance: Record<string, unknown> | undefined = undefined, route: string | null = null) =>
  (TypedCommandsMixin as any).options.computed.commandTarget.get.call({
    $store: { state: { config: { apiUrl } }, getters: { 'config/getCurrentInstance': instance } },
    $route: { params: { printer: route } }
  }) as string

afterEach(() => { cloudState.activePrinterId = null; cloudState.account = null })

// KAN-7617: a Bluetooth reconnect rewrites the address; it is the same printer, and not a switch.
describe('commandTarget is a stable printer identity', () => {
  it('stays the same when a reconnect rewrites the address of the same cloud or Bluetooth printer', () => {
    cloudState.activePrinterId = 'aa'.repeat(32)
    expect(target('http://a')).toBe(target('http://rewritten'))
  })

  it('stays the same for a LAN printer with an endpoint id whose address changed', () => {
    const instance = { endpointId: 'ee'.repeat(32) }
    expect(target('http://10.0.0.5', instance)).toBe(target('http://muon-newt.local', instance))
  })

  it('still differs between two printers, however each is reached', () => {
    cloudState.activePrinterId = 'aa'.repeat(32)
    const a = target('http://a')
    cloudState.activePrinterId = 'bb'.repeat(32)
    expect(target('http://a')).not.toBe(a)
    cloudState.activePrinterId = null
    expect(target('http://10.0.0.5')).not.toBe(target('http://10.0.0.6'))
    expect(target('http://10.0.0.5', { endpointId: 'cc'.repeat(32) })).not.toBe(target('http://10.0.0.5', { endpointId: 'dd'.repeat(32) }))
  })

  it('still differs between accounts and between routes', () => {
    cloudState.activePrinterId = 'aa'.repeat(32)
    const none = target('http://a')
    cloudState.account = { id: 'x', name: 'X', email: 'x@example.test', created_at: 0 }
    expect(target('http://a')).not.toBe(none)
    expect(target('http://a', undefined, 'boxwood')).not.toBe(target('http://a', undefined, 'walnut'))
  })

  it('names the identity in the order cloud id, endpoint id, address', () => {
    const store = { state: { config: { apiUrl: 'http://a' } }, getters: { 'config/getCurrentInstance': { endpointId: 'EE' } } }
    expect(printerIdentity(store, 'AB')).toBe('cloud:ab')
    expect(printerIdentity(store, null)).toBe('endpoint:ee')
    expect(printerIdentity({ ...store, getters: {} }, null)).toBe('address:http://a')
  })
})
