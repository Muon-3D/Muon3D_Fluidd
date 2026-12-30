import { describe, expect, it } from 'vitest'
import {
  checkup,
  extractRecentSignIns,
  formatActivityEvent,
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
    expect(hiddenPasskey.note).toBe('You can add a passkey here even when there’s no prompt at sign-in.')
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

  describe('Printers card never claims a live state (Jack: no false state)', () => {
    const base = { id: 'p', name: 'Boxwood', online: true, shared: false, shared_by: 'Sam', role: 'operator' as const }

    it('owned printers carry no share line, shared ones say who and what the person may do', () => {
      expect(formatPrinterRow(base).shareLine).toBe('')
      expect(formatPrinterRow({ ...base, shared: true }).shareLine).toBe('Shared by Sam · can print')
      expect(formatPrinterRow({ ...base, shared: true, role: 'viewer', online: false }).shareLine).toBe('Shared by Sam · can watch')
    })

    it('links every row to the printer in Control', () => {
      expect(formatPrinterRow(base).controlHref).toMatch(/^https:\/\/control\.muon3d\.com\/.+/)
    })
  })

  describe('Printer snapshots in the list (6.1)', () => {
    const now = new Date(2026, 0, 1, 12).getTime()
    const base = { id: 'p', name: 'Printer A', online: true, last_route: 'lan' as const }
    const job = { state: 'printing', filename: 'parts/Clips.gcode', print_duration: 3600, progress: 0.5, read_at: now / 1000 - 5 }

    it('uses the reported progress and observation time for the estimate', () => {
      const row = formatPrinterRow({ ...base, job }, now)
      expect(row.pill).toBe('printing')
      expect(row.subLine).toBe('Clips · 50% · done 12:59')
      expect(row.leftSeconds).toBe(3595)
      expect(row.hasJobState).toBe(true)
      expect(row.hasConnection).toBe(true)
    })

    it('keeps the paused estimate still and honours a newer offline state', () => {
      const row = formatPrinterRow({ ...base, job: { ...job, state: 'paused' } }, now)
      expect(row.pill).toBe('paused')
      expect(row.subLine).toBe('Clips · 50% · paused')
      expect(row.leftSeconds).toBe(3600)
      const offline = formatPrinterRow({ ...base, online: false, job }, now)
      expect(offline.pill).toBe('offline')
      expect(offline.leftSeconds).toBeNull()
      expect(offline.subLine).not.toContain('Clips')
    })

    it('uses only explicit states, routes and valid estimates', () => {
      expect(formatPrinterRow({ ...base, last_route: null }).hasConnection).toBe(false)
      expect(formatPrinterRow(base).hasJobState).toBe(false)
      expect(formatPrinterRow({ ...base, job: { state: 'unknown' } }).hasJobState).toBe(false)
      expect(formatPrinterRow({ ...base, job: { state: 'error', read_at: Date.now() / 1000 } }).pill).toBe('error')
      expect(formatPrinterRow({ ...base, job: { state: 'standby' } }).hasJobState).toBe(true)
      for (const progress of [null, -1, NaN, 0.01, 2]) {
        const row = formatPrinterRow({ ...base, job: { ...job, progress } }, now)
        expect(row.leftSeconds).toBeNull()
        expect(row.subLine).not.toMatch(/NaN|done|200%|-100%/)
      }
      expect(formatPrinterRow({ ...base, job: { state: 'printing' } }).subLine).toBe('Printing, time unknown')
    })
  })

  describe('Connection badge table (E04 3.3.2)', () => {
    const base = { id: 'p', name: 'Boxwood', online: true, shared: false, shared_by: 'Sam' }
    it.each([
      [{ shared: true, online: false }, 'Shared with you', 'users'],
      [{ shared: true }, 'Shared with you', 'users'],
      [{ online: false }, 'Cloud · offline', 'cloud-off'],
      [{ last_route: 'lan' as const }, 'Wi-Fi', 'wifi'],
      [{ last_route: 'ble' as const }, 'Bluetooth', 'bluetooth'],
      [{ last_route: 'cloud' as const }, 'Cloud', 'cloud'],
      [{ last_route: null }, 'Cloud', 'cloud']
    ])('%j', (extra, label, icon) => {
      const r = formatPrinterRow({ ...base, ...extra })
      expect([r.connLabel, r.connIcon]).toEqual([label, icon])
    })
  })

  describe('Recent activity sentences (E04 3.7)', () => {
    const at = 1_796_000_000
    const f = (kind: string, detail: Record<string, unknown> = {}, device: string | null = 'Chrome on Windows') =>
      formatActivityEvent({ id: 'x', kind, at, device, detail }, id => id, at * 1000)

    it('words the known kinds as the table says', () => {
      expect(f('sign_in', { client: 'control', method: 'passkey' })?.sentence).toBe('Signed in to Muon3D Control with a passkey')
      expect(f('email_links_on')?.sentence).toBe('Turned on emailed sign-in links')
      expect(f('token_created', { name: 'CI' })?.sentence).toBe('Created a token: CI')
      expect(f('token_rotated', { name: 'CI' })?.icon).toBe('rotate-cw')
      expect(f('token_revoked', { name: 'CI' })?.sentence).toBe('Revoked a token: CI')
      expect(f('export_requested')?.sentence).toBe('Asked for a copy of your data')
      expect(f('export_downloaded')?.sentence).toBe('Downloaded your data')
      expect(f('remembered_forgotten', { label: 'Safari' })?.sentence).toBe('Forgot this account on Safari')
      expect(f('signed_out_everywhere', { ended: 3 })?.detail).toBe('3 devices')
    })

    it('skips kinds it does not know', () => {
      expect(f('something_new')).toBeNull()
    })
  })
})

it('KAN-14835: the account list dates a retained print without a live estimate', () => {
  const now = Date.now()
  const row = formatPrinterRow({ id: 'p', name: 'M1', online: true, job: { state: 'printing', progress: 0.43, print_duration: 90, read_at: now / 1000 - 120 } }, now)
  expect(row.subLine).toContain('Printing 43%, 2 min. ago')
  expect(row.pill).toBe('unknown')
  expect(row.leftSeconds).toBeNull()
})
