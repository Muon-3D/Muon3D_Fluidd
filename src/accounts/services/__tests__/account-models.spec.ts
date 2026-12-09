import { describe, expect, it } from 'vitest'
import {
  checkup,
  clockText,
  extractRecentSignIns,
  formatActivityEvent,
  jobLeftSeconds,
  jobName,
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

  describe('Printers card state table (E04 3.3.1), one case per row', () => {
    const NOW = 1_796_000_000_000
    const sec = Math.floor(NOW / 1000)
    const base = { id: 'p', name: 'Boxwood', online: true, shared: false, shared_by: 'Sam', role: 'operator' as const, last_seen: sec - 3 * 3600 }
    const job = (state: string, progress = 0.5) => ({ state, filename: 'parts/bracket v2.gcode', progress, print_duration: 600, read_at: sec })

    it('row 1: shared and offline', () => {
      const r = formatPrinterRow({ ...base, shared: true, online: false }, NOW, job('printing'))
      expect([r.pill, r.subLine, r.note]).toEqual(['offline', 'Shared by Sam · not answering', 'seen 3 h ago'])
      expect(r.leftSeconds).toBeNull()
    })

    it('row 2: offline', () => {
      const r = formatPrinterRow({ ...base, online: false }, NOW, job('printing'))
      expect([r.pill, r.subLine]).toEqual(['offline', 'Not answering'])
    })

    it('row 3: printing, owned or shared, with the time left and a done-at clock', () => {
      const r = formatPrinterRow(base, NOW, job('printing'))
      expect(r.pill).toBe('printing')
      expect(r.subLine).toMatch(/^bracket v2 · 50% · done \d\d:\d\d$/)
      expect(r.leftSeconds).toBe(600)
      expect(r.lastUsedText).toBe('Now')
      expect(formatPrinterRow({ ...base, shared: true }, NOW, job('printing')).pill).toBe('printing')
    })

    it('row 4: paused, owned or shared', () => {
      const r = formatPrinterRow(base, NOW, job('paused'))
      expect([r.pill, r.subLine, r.leftSeconds]).toEqual(['paused', 'bracket v2 · 50% · paused', 600])
      expect(formatPrinterRow({ ...base, shared: true }, NOW, job('paused')).pill).toBe('paused')
    })

    it('row 5: shared and online reads "can print" or "can watch", with Needs attention on error', () => {
      expect(formatPrinterRow({ ...base, shared: true }, NOW, job('standby')).subLine).toBe('Shared by Sam · can print')
      expect(formatPrinterRow({ ...base, shared: true, role: 'viewer' }, NOW, null).subLine).toBe('Shared by Sam · can watch')
      const err = formatPrinterRow({ ...base, shared: true }, NOW, job('error'))
      expect([err.pill, err.subLine]).toEqual(['error', 'Shared by Sam · can print'])
    })

    it('row 6: online and the job state is error', () => {
      const r = formatPrinterRow(base, NOW, job('error'))
      expect([r.pill, r.subLine]).toEqual(['error', 'bracket v2 · stopped with an error'])
    })

    it('row 7: standby, complete, cancelled, unknown, or a failed read is Idle and Ready', () => {
      for (const state of ['standby', 'complete', 'cancelled', 'unknown']) {
        const r = formatPrinterRow(base, NOW, job(state))
        expect([r.pill, r.subLine]).toEqual(['idle', 'Ready'])
      }
      expect(formatPrinterRow(base, NOW, null).subLine).toBe('Ready')
    })

    it('shows the pill only when progress is under 2 percent or there is no print time', () => {
      expect(jobLeftSeconds({ state: 'printing', progress: 0.01, print_duration: 600 })).toBeNull()
      expect(jobLeftSeconds({ state: 'printing', progress: 0.5, print_duration: 0 })).toBeNull()
      expect(jobLeftSeconds({ state: 'printing', progress: 0.25, print_duration: 100 })).toBe(300)
    })

    it('names the job without folders or the gcode extension', () => {
      expect(jobName('a/b\\c.gcode')).toBe('c')
      expect(jobName('plate.G')).toBe('plate')
      expect(jobName(null)).toBe('A print')
      expect(clockText(3725)).toBe('1:02:05')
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
