import { describe, expect, it } from 'vitest'
import { resolveSlug } from '..'
import type { PrinterTarget } from '..'
import { slugForCloudPrinter, slugForIdentity, slugForMdnsHost, slugForNearby } from '../slug'

// KAN-11653: the address of a printer must not flip between /muon-hazel-41c2 and /hazel-41c2.
describe('a printer named by its machine name has one address', () => {
  const machine = 'muon-hazel-41c2'

  it('is /hazel-41c2 from the identity, the .local name, the account and the nearby list alike', () => {
    expect(slugForMdnsHost(`${machine}.local`)).toBe('hazel-41c2')
    expect(slugForIdentity({ name: machine, derived_name: machine, suffix: '41c2' })).toBe('hazel-41c2')
    expect(slugForIdentity({ derived_name: machine, suffix: '41C2' })).toBe('hazel-41c2')
    expect(slugForCloudPrinter({ id: 'f1f6920f757634a1', name: machine })).toBe('hazel-41c2')
    expect(slugForNearby({ id: 'f1f6920f757634a1', name: machine })).toMatch(/^hazel-41c2-[a-z0-9]{4}$/)
  })

  it('leaves a person\'s own name that merely begins with "muon" whole', () => {
    expect(slugForIdentity({ name: 'Muonster', suffix: '41c2' })).toBe('muonster-41c2')
    expect(slugForIdentity({ name: 'Muon Blue', suffix: '41c2' })).toBe('muon-blue-41c2')
    expect(slugForIdentity({ name: 'Muon Blue 41C2', suffix: '41c2' })).toBe('muon-blue-41c2')
    expect(slugForIdentity({ name: 'muon-blue', suffix: '41c2' })).toBe('muon-blue-41c2')
    expect(slugForCloudPrinter({ id: 'f1f6920f757634a1', name: 'Muon Blue · 41C2' })).toBe('muon-blue-41c2')
    expect(slugForCloudPrinter({ id: 'f1f6920f757634a1', name: 'Muonster' })).toMatch(/^muonster-[a-z0-9]{4}$/)
    expect(slugForNearby({ id: 'f1f6920f757634a1', name: 'Muon Blue' })).toMatch(/^muon-blue-[a-z0-9]{4}$/)
  })

  it('an old link, /muon-hazel-41c2, still opens the same printer', () => {
    const hazel: PrinterTarget = {
      kind: 'local',
      slug: 'hazel-41c2',
      instance: { name: 'Hazel · 41C2', apiUrl: 'http://hazel.invalid', socketUrl: 'ws://hazel.invalid/websocket', active: false }
    }
    expect(resolveSlug('muon-hazel-41c2', [hazel])).toBe(hazel)
  })
})
