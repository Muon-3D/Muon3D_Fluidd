import { describe, expect, it } from 'vitest'
import { canControlCloud, cloudControlBlocked, homeCardMenuRows, type HomeCardMenuContext } from '../home-card-menu'

const context: HomeCardMenuContext = { kind: 'own', state: 'printing', signedIn: true }
const rowsFor = (overrides: Partial<HomeCardMenuContext> = {}) => homeCardMenuRows({ ...context, ...overrides })
const ids = (overrides?: Partial<HomeCardMenuContext>) => rowsFor(overrides).map(row => row.id)

const open = { id: 'open', icon: 'open', label: 'Open', hint: '↵' }
const move = { id: 'move', icon: 'move', label: 'Move to bench…' }
const details = { id: 'details', icon: 'info', label: 'Details' }
const connection = { id: 'connection', icon: 'wifi', label: 'Connection', hint: '›' }
const separator = { id: 'separator' }
const remove = { id: 'remove', icon: 'trash', label: 'Remove from Control', danger: true }

const printActions = [
  ['printing', { id: 'pause', icon: 'pause', label: 'Pause', hint: 'P' }],
  ['paused', { id: 'resume', icon: 'play', label: 'Resume', hint: 'P' }],
  ['idle', { id: 'start', icon: 'play', label: 'Start a print…', hint: 'S' }],
  ['offline', { id: 'start', icon: 'play', label: 'Start', disabled: true }]
] as const

describe('the card menu control gate is an allow-list for cloud entries (KAN-9761, KAN-9770)', () => {
  const blocked = (role: string | null | undefined) => cloudControlBlocked({ role })

  it.each([
    ['viewer', 'viewer'], ['member', 'member'], ['undefined', undefined], ['null', null], ['empty', ''],
    ['admin', 'admin'], ['random', 'random'], ['wrong case', 'Operator'], ['wrong case owner', 'OWNER']
  ] as const)('has no Pause or Resume on a cloud entry whose role is %s, and keeps Open, Move and Details', (_name, role) => {
    expect(blocked(role)).toBe(true)
    for (const kind of ['shared', 'own'] as const) {
      for (const state of ['printing', 'paused'] as const) {
        const got = ids({ kind, state, controlBlocked: blocked(role) })
        for (const id of ['pause', 'resume', 'stop']) expect(got).not.toContain(id)
        expect(got).toEqual(expect.arrayContaining(['open', 'move', 'details']))
      }
    }
  })

  it.each([['operator'], ['owner']] as const)('keeps Pause and Resume for a cloud role of %s', role => {
    expect(blocked(role)).toBe(false)
    for (const kind of ['shared', 'own'] as const) {
      expect(ids({ kind, state: 'printing', controlBlocked: blocked(role) })).toContain('pause')
      expect(ids({ kind, state: 'paused', controlBlocked: blocked(role) })).toContain('resume')
    }
  })

  it('never blocks a LAN-only entry (no cloud record), in any state', () => {
    expect(cloudControlBlocked(null)).toBe(false)
    expect(cloudControlBlocked(undefined)).toBe(false)
    for (const state of ['printing', 'paused', 'idle', 'offline'] as const) {
      const got = ids({ kind: 'own', state, controlBlocked: cloudControlBlocked(undefined) })
      expect(got).toContain(printActions.find(([s]) => s === state)![1].id)
    }
  })

  it('does not hide Start on a blocked cloud entry that is not printing', () => {
    expect(ids({ kind: 'shared', state: 'idle', controlBlocked: true })).toContain('start')
  })

  it('leaves a Bluetooth-only entry as it was: a disabled Start', () => {
    for (const state of ['printing', 'paused', 'idle'] as const) {
      const rows = rowsFor({ kind: 'bt-only', state, controlBlocked: cloudControlBlocked(undefined) })
      expect(rows).toContainEqual({ id: 'start', icon: 'play', label: 'Start a print…', disabled: true, hint: 'Over Bluetooth, start a stored job from its page' })
    }
  })

  it('reads the role: only operator and owner may control', () => {
    expect(canControlCloud({ role: 'operator' })).toBe(true)
    expect(canControlCloud({ role: 'owner' })).toBe(true)
    for (const role of ['viewer', 'member', '', 'admin', undefined, null]) expect(canControlCloud({ role })).toBe(false)
    expect(canControlCloud({})).toBe(false)
    expect(canControlCloud(null)).toBe(false)
  })
})

describe('homeCardMenuRows', () => {
  it.each(printActions)('lists the full own %s menu', (state, action) => {
    expect(rowsFor({ state, hasConnection: true })).toStrictEqual([
      open,
      action,
      { id: 'share', icon: 'shared', label: 'Share…' },
      { id: 'rename', icon: 'edit', label: 'Rename', hint: 'F2' },
      move,
      details,
      connection,
      separator,
      remove
    ])
  })

  it.each(printActions)('lists the full shared %s menu with the owner note', (state, action) => {
    expect(rowsFor({ kind: 'shared', state, ownerName: 'Alex Example', hasConnection: true, canLeave: true })).toStrictEqual([
      open,
      action,
      move,
      details,
      connection,
      separator,
      { id: 'leave', icon: 'leave', label: 'Leave', danger: true, note: 'Only Alex Example can rename or share it.' }
    ])
  })

  it('keeps Leave off until enabled', () => {
    expect(ids({ kind: 'shared' })).toEqual(['open', 'pause', 'move', 'details'])
  })

  it.each(['printing', 'paused', 'idle', 'offline'] as const)('lists Bluetooth-only %s actions with Start disabled', state => {
    expect(rowsFor({ kind: 'bt-only', state, hasConnection: true })).toStrictEqual([
      open,
      {
        id: 'start',
        icon: 'play',
        label: 'Start a print…',
        disabled: true,
        hint: 'Over Bluetooth, start a stored job from its page'
      },
      move,
      details,
      connection,
      separator,
      remove
    ])
  })

  const found = { kind: 'found', canSave: true, hasConnection: true } as const
  const save = { id: 'save', icon: 'download', label: 'Save to this browser' }

  it.each(['printing', 'paused', 'idle', 'offline'] as const)('lists the full found %s menu', state => {
    expect(rowsFor({ ...found, state })).toStrictEqual([open, save, details, connection])
  })

  it.each([
    [false, 'Details'],
    [true, 'Show on network']
  ] as const)('lists found actions with onNetwork=%s while Bluetooth is open', (onNetwork, label) => {
    expect(rowsFor({ ...found, onNetwork, bleLinkOpen: true })).toStrictEqual([
      open,
      save,
      { ...details, label },
      connection
    ])
  })

  it('keeps Save off until enabled', () => {
    expect(ids({ kind: 'found' })).toEqual(['open', 'details'])
  })

  it('shows the network label for Wi-Fi printers', () => {
    expect(rowsFor({ onNetwork: true }).find(row => row.id === 'details')).toMatchObject({ label: 'Show on network' })
  })

  it('inserts Connection with a chevron after Details', () => {
    expect(ids({ hasConnection: true }).slice(-4)).toEqual(['details', 'connection', 'separator', 'remove'])
    expect(rowsFor({ hasConnection: true }).find(row => row.id === 'connection')).toMatchObject({ hint: '›' })
  })

  it('inserts Disconnect Bluetooth before the hairline, after Connection when present', () => {
    expect(ids({ hasConnection: true, bleLinkOpen: true }).slice(-5))
      .toEqual(['details', 'connection', 'ble-disconnect', 'separator', 'remove'])
    expect(ids({ bleLinkOpen: true }).slice(-4)).toEqual(['details', 'ble-disconnect', 'separator', 'remove'])
    expect(rowsFor({ bleLinkOpen: true }).find(row => row.id === 'ble-disconnect')).toMatchObject({ label: 'Disconnect Bluetooth' })
  })
})
