/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import type { DirectoryEntry } from '@/services/muon-cloud/directory'
import { printAccess, VIEW_ONLY_REASON } from '../access'

function makeEntry (overrides: Partial<DirectoryEntry> = {}): DirectoryEntry {
  return {
    key: 'cloud:p1',
    section: 'cloud',
    name: 'Walnut',
    endpointId: 'a'.repeat(64),
    health: 'online',
    detail: 'Ready',
    host: null,
    active: null,
    linkedTo: 'mine',
    saved: [],
    ...overrides
  }
}

describe('printAccess', () => {
  it('refuses a cloud viewer share with the view-only message', () => {
    const entry = makeEntry({
      cloud: {
        id: 'a'.repeat(64),
        name: 'Walnut',
        model: 'Muon3D M1',
        version: '1.0.0',
        linked_at: 1,
        last_seen: 2,
        online: true,
        online_since: 1,
        role: 'viewer',
        shared: true
      }
    })
    expect(printAccess(entry)).toEqual({ ok: false, reason: VIEW_ONLY_REASON })
    expect(printAccess(entry).reason).toBe('View only: ask the owner for print access')
  })

  it('allows an owner or shared operator cloud printer', () => {
    const ownerCloud = {
      id: 'a'.repeat(64),
      name: 'Walnut',
      model: 'Muon3D M1',
      version: '1.0.0',
      linked_at: 1,
      last_seen: 2,
      online: true,
      online_since: 1,
      role: 'operator' as const,
      shared: false
    }
    const owner = makeEntry({ cloud: ownerCloud })
    const operator = makeEntry({
      cloud: { ...ownerCloud, shared: true }
    })
    expect(printAccess(owner)).toEqual({ ok: true, reason: null })
    expect(printAccess(operator)).toEqual({ ok: true, reason: null })
  })

  it('allows open, local/LAN, Bluetooth, and legacy cloud printers without requiring a grant', () => {
    const openLan = makeEntry({
      key: 'found:192.168.1.50',
      section: 'found',
      linkedTo: 'none',
      cloud: undefined,
      lan: {
        host: '192.168.1.50',
        apiUrl: 'http://192.168.1.50',
        name: 'Boxwood',
        endpointId: null,
        link: { phase: 'unlinked' },
        entry: 'open'
      }
    })
    const localSaved = makeEntry({
      key: 'local:http://192.168.1.51',
      section: 'local',
      linkedTo: 'none',
      cloud: undefined
    })
    const legacyCloud = makeEntry({
      cloud: {
        id: 'b'.repeat(64),
        name: 'Oak',
        model: 'Muon3D M1',
        version: '1.0.0',
        linked_at: 1,
        last_seen: 2,
        online: true,
        online_since: 1
      }
    })
    expect(printAccess(openLan)).toEqual({ ok: true, reason: null })
    expect(printAccess(localSaved)).toEqual({ ok: true, reason: null })
    expect(printAccess(legacyCloud)).toEqual({ ok: true, reason: null })
  })
})
