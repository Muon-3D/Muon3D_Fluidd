import { describe, expect, it } from 'vitest'
import {
  checkup,
  extractRecentSignIns,
  filterExternalApps,
  formatPrinterRow,
  groupSessionsToDevices,
  initialsOf,
  mapActivityToSpool,
  shortAgo,
  sortPrinterRows
} from '../account-models'
import type { AccountMe } from '../account-api'

describe('account-models', () => {
  it('computes single-letter initial from name or email', () => {
    expect(initialsOf('Jack Wilson', 'jack@muon3d.com')).toBe('J')
    expect(initialsOf('alice', 'alice@muon3d.com')).toBe('A')
    expect(initialsOf('', 'sarah@example.test')).toBe('S')
  })

  it('formats shortAgo timestamps cleanly', () => {
    const now = 1_796_000_000_000
    expect(shortAgo(Math.floor(now / 1000) - 20, now)).toBe('Now')
    expect(shortAgo(Math.floor(now / 1000) - 180, now)).toBe('3 min ago')
    expect(shortAgo(Math.floor(now / 1000) - 7200, now)).toBe('2 h ago')
    expect(shortAgo(Math.floor(now / 1000) - 86400, now)).toBe('Yesterday')
    expect(shortAgo(Math.floor(now / 1000) - 4 * 86400, now)).toBe('4 days ago')
  })

  it('computes security check-up arcs and respects passkey_prompt hidden (12.2′)', () => {
    const baseMe = (overrides: Partial<AccountMe> = {}): AccountMe => ({
      account: { id: 'a1', name: 'Jack', email: 'jack@muon3d.com', created_at: 1, has_password: true, two_step: false },
      email_verified: true,
      sign_in: { password: true, passkeys: 2, identities: [], two_step: true },
      passkey_prompt: 'show',
      ...overrides
    })

    const allGood = checkup(baseMe())
    expect(allGood.done).toBe(3)
    expect(allGood.next).toBeNull()

    const needsPasskey = checkup(baseMe({ sign_in: { password: true, passkeys: 0, identities: [], two_step: false }, passkey_prompt: 'show' }))
    expect(needsPasskey.done).toBe(1)
    expect(needsPasskey.next?.id).toBe('passkey')
    expect(needsPasskey.note).toBeNull()

    const hiddenPasskey = checkup(baseMe({ sign_in: { password: true, passkeys: 0, identities: [], two_step: false }, passkey_prompt: 'hidden' }))
    expect(hiddenPasskey.done).toBe(1)
    expect(hiddenPasskey.note).toContain('Not now')
  })

  it('enforces shared_offline_row_wins and sorts printers by last_used', () => {
    const offlineShared = formatPrinterRow({
      id: 'p1',
      name: 'Workshop M1',
      online: false,
      shared: true,
      shared_by: 'Sam',
      role: 'operator',
      last_seen: 1_795_000_000,
      last_used_at: 1_795_000_000
    })
    expect(offlineShared.pill).toBe('offline')
    expect(offlineShared.connLabel).toBe('Shared with you')
    expect(offlineShared.subLine).toContain('Shared by Sam')

    const onlineOwned = formatPrinterRow({
      id: 'p2',
      name: 'Studio M1',
      online: true,
      shared: false,
      last_seen: 1_796_000_000,
      last_used_at: 1_796_000_000
    })
    expect(onlineOwned.pill).toBe('idle')
    expect(onlineOwned.connLabel).toBe('Cloud')

    const sorted = sortPrinterRows([offlineShared, onlineOwned], 'last_used')
    expect(sorted[0].id).toBe('p2')
  })

  it('excludes first-party Muon3D apps from Connected apps (6.4a/6.4b)', () => {
    const visible = filterExternalApps([
      { client_id: 'fluidd', name: 'Muon3D Control', scopes: ['printers:read'], first_party: true, approved_at: 100 },
      { client_id: 'slicer', name: 'Muon3D Slicer', scopes: ['printers:read'], approved_at: 100 },
      { client_id: 'library', name: 'Muon3D Library', scopes: ['profile'], approved_at: 100 },
      { client_id: 'octoprint-bridge', name: 'OctoBridge', scopes: ['printers:read'], approved_at: 100 }
    ])
    expect(visible.map(a => a.client_id)).toEqual(['octoprint-bridge'])
  })

  it('groups sessions by parent_id and surfaces the current session first', () => {
    const groups = groupSessionsToDevices([
      { id: 's2', device_label: 'Safari on iPhone', device: '', kind: 'browser', created_at: 100, last_used_at: 200, current: false },
      { id: 's1', device_label: 'Chrome on macOS', device: '', kind: 'browser', created_at: 100, last_used_at: 300, current: true },
      { id: 's3', parent_id: 's1', device_label: 'Chrome on macOS', device: '', kind: 'browser', created_at: 110, last_used_at: 350, current: false }
    ])
    expect(groups).toHaveLength(2)
    expect(groups[0].current).toBe(true)
    expect(groups[0].device).toBe('Mac')
    expect(groups[0].browserOrApp).toBe('Chrome')
  })

  it('maps activity days into the 371-day spool and reports empty when zero', () => {
    const empty = mapActivityToSpool(null, null, new Date(2026, 11, 8))
    expect(empty.empty).toBe(true)
    expect(empty.totalHours).toBe(0)

    const populated = mapActivityToSpool({
      days: [{
        day: '2026-12-08',
        print_seconds: 7200,
        prints: 2,
        by_printer: [{ printer_id: 'p1', print_seconds: 7200, prints: 2 }]
      }],
      printers: [{ id: 'p1', name: 'Studio M1' }],
      from: '2025-12-08',
      to: '2026-12-08',
      totals: { print_seconds: 7200, prints: 2, active_days: 1, busiest: null }
    }, null, new Date(2026, 11, 8))
    expect(populated.empty).toBe(false)
    expect(populated.totalHours).toBe(2)
    expect(populated.totalPrints).toBe(2)
  })

  it('filters sign_in events for Recent sign-ins', () => {
    const out = extractRecentSignIns([
      { id: '1', kind: 'sign_in', device: 'Chrome on Mac', at: 300 },
      { id: '2', kind: 'password_changed', at: 200 },
      { id: '3', kind: 'sign_in', device: 'Muon3D app on iPhone', at: 100 }
    ])
    expect(out.map(e => e.id)).toEqual(['1', '3'])
  })
})
