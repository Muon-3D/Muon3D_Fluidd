import { describe, expect, it } from 'vitest'
import { parseKnobs, parsePermissions, permissionsPath, refusal, switchPath, valueLabel } from '../api'
import * as permissionsApi from '../api'
import { applyChanges } from '../apply'

describe('refusal', () => {
  it('reads the message and code from detail', () => {
    expect(refusal({ detail: { code: 'permission_restricted', message: 'Only the owner.', allowed: 'the owner' } })).toEqual({ message: 'Only the owner.', code: 'permission_restricted' })
  })

  it('reads a string error code alongside the detail message', () => {
    expect(refusal({ error: 'owner_only', detail: { message: 'Only the owner.' } })).toEqual({ message: 'Only the owner.', code: 'owner_only' })
  })

  it('reads an older error message and defaults the missing code', () => {
    expect(refusal({ error: { message: 'Only at the printer' } })).toEqual({ message: 'Only at the printer', code: '' })
  })

  it('uses the default message and code when the printer gives neither', () => {
    expect(refusal({})).toEqual({ message: "The printer didn't take that change.", code: '' })
  })
})

describe('security permissions', () => {
  it('never reports a bare 202 consent response as applied or saved', async () => {
    const data = { consent_required: true }
    const exports: Record<string, unknown> = permissionsApi
    for (const [name, helper] of Object.entries(exports)) {
      if (!name.endsWith('Outcome') || typeof helper !== 'function') continue
      expect(['applied', 'saved', 'switch'], name).not.toContain(helper(202, data)?.kind)
    }
    const post = async () => ({ status: 202, data })
    const result = await applyChanges({
      post,
      managed: false,
      changes: [{ kind: 'switch', id: 'hotspot_change_confirm', value: true }]
    })
    expect(result.saved).toEqual([])
    expect(result.refused).toHaveLength(1)
  })

  it('reads every reported setting in order, with Control\'s words for known ones and the printer\'s for the rest', () => {
    const knobs = parseKnobs({
      result: {
        knobs: [
          { id: 'lockdown', value: 'owner' },
          { id: 'usb_print', label: 'Print from a USB stick', description: 'A stick in the front port.', value: 'anyone', values: ['anyone', 'owner'] },
          { id: 'plate_clear', value: 'anyone' },
          { id: 'remote_print', value: 'owner_or_admin' },
          { id: 'novalue' },
          'nonsense'
        ]
      }
    })
    expect(knobs?.map(k => [k.id, k.label, k.value, k.readOnly])).toEqual([
      ['lockdown', 'Lockdown', 'owner', false],
      ['usb_print', 'Print from a USB stick', 'anyone', false],
      ['plate_clear', 'Confirm the plate is empty', 'anyone', false],
      ['remote_print', 'remote_print', 'owner_or_admin', true]
    ])
    expect(knobs?.map(k => k.generic)).toEqual([false, false, false, true])
    expect(valueLabel('owner_or_admin')).toBe('Owner or admin')
    expect(valueLabel('owner_at_printer')).toBe('Owner, at the printer')
    expect(valueLabel('owner_and_shared')).toBe('Owner and shared users')
    expect(knobs?.[0].values).toEqual(['anyone', 'owner_and_shared', 'owner', 'owner_at_printer'])
    expect(knobs?.[1].values).toEqual(['anyone', 'owner'])
    expect(parseKnobs({})).toBeNull()
  })

  it('reads claimed, switches and fixed rows, and trusts read_only and fixed from the printer', () => {
    const list = parsePermissions({
      claimed: true,
      knobs: [
        { id: 'wifi_change', value: 'owner_and_shared' },
        { id: 'dev_mode', value: 'owner', read_only: false },
        { id: 'dev_mode_first_entry', value: 'owner_at_printer', fixed: true, read_only: true },
        { id: 'update_install', value: 'owner', read_only: true }
      ],
      switches: [{ id: 'hotspot_change_confirm', label: 'Confirm', value: false, default: false }, { id: 'bad' }]
    })
    expect(list?.claimed).toBe(true)
    // Defaults: open (anyone) when the printer sends none, claimed or not; a fixed row has none; read_only is the printer's word.
    expect(list?.knobs.map(k => [k.id, k.defaultValue, k.fixed, k.readOnly])).toEqual([
      ['wifi_change', 'anyone', false, false],
      ['dev_mode', '', false, false],
      ['dev_mode_first_entry', '', true, true],
      ['update_install', 'anyone', false, true]
    ])
    expect(list?.switches).toEqual([{ id: 'hotspot_change_confirm', label: 'Confirm', description: '', value: false, defaultValue: false, readOnly: false }])
  })

  it('KAN-2457: a claimed printer with no default of its own is open too, and its own default wins', () => {
    const list = parsePermissions({ claimed: true, knobs: [{ id: 'wifi_change', value: 'owner' }, { id: 'hotspot_toggle', value: 'owner', default: 'owner_and_shared' }], switches: [] })
    expect(list?.knobs.map(k => k.defaultValue)).toEqual(['anyone', 'owner_and_shared'])
  })

  it('shows open as the default on an open printer, from the printer when it says so', () => {
    const list = parsePermissions({ claimed: false, knobs: [{ id: 'wifi_change', value: 'owner' }, { id: 'lockdown', value: 'owner' }, { id: 'usb_print', value: 'owner', default: 'owner' }], switches: [] })
    expect(list?.knobs.map(k => k.defaultValue)).toEqual(['anyone', '', 'owner'])
  })

  it('still reads the older three-value list: developer mode stays printer only', () => {
    const list = parsePermissions({ knobs: [{ id: 'dev_mode', value: 'anyone', read_only: false }, { id: 'wifi_change', value: 'owner' }] })
    expect(list?.claimed).toBeNull()
    expect(list?.knobs.map(k => [k.id, k.fixed, k.readOnly])).toEqual([['dev_mode', true, true], ['wifi_change', false, false]])
  })

  it('keeps dev_mode printer only unless the list also has dev_mode_first_entry, even when claimed is sent', () => {
    const without = parsePermissions({ claimed: true, knobs: [{ id: 'dev_mode', value: 'owner' }], switches: [] })
    expect(without?.knobs[0]).toMatchObject({ id: 'dev_mode', fixed: true, readOnly: true })
    const withFirst = parsePermissions({ claimed: true, knobs: [{ id: 'dev_mode', value: 'owner' }, { id: 'dev_mode_first_entry', value: 'owner_at_printer', fixed: true }], switches: [] })
    expect(withFirst?.knobs[0]).toMatchObject({ id: 'dev_mode', fixed: false, readOnly: false })
  })

  it('always shows dev_mode_first_entry as printer only, whatever fixed or read_only say', () => {
    for (const fixed of [true, 'true', 1, false, undefined, null]) {
      const list = parsePermissions({ claimed: false, knobs: [{ id: 'dev_mode_first_entry', value: 'anyone', fixed, read_only: false }], switches: [] })
      expect(list?.knobs[0], String(fixed)).toMatchObject({ fixed: true, readOnly: true })
    }
  })

  it('uses /muon-link on a managed session and /server/aux on the LAN', () => {
    expect(permissionsPath(false)).toBe('/server/aux/permissions')
    expect(permissionsPath(true)).toBe('/muon-link/permissions')
    expect(switchPath(false)).toBe('/server/aux/permissions/switch')
    expect(switchPath(true)).toBe('/muon-link/permissions/switch')
  })
})
