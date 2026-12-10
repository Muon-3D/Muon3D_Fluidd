import { describe, expect, it } from 'vitest'
import { homeCardMenuRows, isViewerShare, type HomeCardMenuContext } from '../home-card-menu'

const context: HomeCardMenuContext = { kind: 'own', state: 'printing', signedIn: true }
const rowsFor = (overrides: Partial<HomeCardMenuContext> = {}) => homeCardMenuRows({ ...context, ...overrides })
const ids = (overrides?: Partial<HomeCardMenuContext>) => rowsFor(overrides).map(row => row.id)

const open = { id: 'open', icon: 'open', label: 'Open', hint: '↵' }
const move = { id: 'move', icon: 'move', label: 'Move to bench…' }
const details = { id: 'details', icon: 'info', label: 'Details' }
const connection = { id: 'connection', icon: 'wifi', label: 'Connection', hint: '›' }
const separator = { id: 'separator' }
const remove = { id: 'remove', icon: 'trash', label: 'Remove from Control', danger: true }

const stop = { id: 'stop', icon: 'x', label: 'Stop print…', danger: true }
const stopFor = (state: string) => (state === 'printing' || state === 'paused' ? [stop] : [])

const printActions = [
  ['printing', { id: 'pause', icon: 'pause', label: 'Pause', hint: 'P' }],
  ['paused', { id: 'resume', icon: 'play', label: 'Resume', hint: 'P' }],
  ['idle', { id: 'start', icon: 'play', label: 'Start a print…', hint: 'S' }],
  ['offline', { id: 'start', icon: 'play', label: 'Start', disabled: true }]
] as const

describe('a printer shared to watch only (KAN-9761)', () => {
  it.each(['printing', 'paused'] as const)('has no Pause, Resume or Stop on a %s viewer share, and keeps Open, Move and Details', state => {
    const got = ids({ kind: 'shared', state, viewer: true })
    for (const id of ['pause', 'resume', 'stop']) expect(got).not.toContain(id)
    expect(got).toEqual(expect.arrayContaining(['open', 'move', 'details']))
  })

  it.each([
    ['an operator share', { kind: 'shared', viewer: false }],
    ['a share with no viewer flag', { kind: 'shared' }],
    ['an owned printer', { kind: 'own', viewer: false }]
  ] as const)('keeps Pause and Stop on %s', (_name, overrides) => {
    expect(ids({ ...overrides, state: 'printing' })).toEqual(expect.arrayContaining(['pause', 'stop']))
    expect(ids({ ...overrides, state: 'paused' })).toEqual(expect.arrayContaining(['resume', 'stop']))
  })

  it('reads the role the dashboard gate reads: only "viewer" is a viewer', () => {
    expect(isViewerShare({ role: 'viewer' })).toBe(true)
    expect(isViewerShare({ role: 'operator' })).toBe(false)
    expect(isViewerShare({})).toBe(false)
    expect(isViewerShare(null)).toBe(false)
  })
})

describe('homeCardMenuRows for a new printer (KAN-9303, frame 2.22a)', () => {
  it('has only Set up, Details and Connection', () => {
    expect(rowsFor({ kind: 'new', state: 'idle', hasConnection: true })).toStrictEqual([
      { id: 'set-up', icon: 'open', label: 'Set up', hint: '↵' },
      details,
      connection
    ])
  })

  it('never offers Share, Rename, Start, Move or Remove, and drops Connection without one', () => {
    const rows = ids({ kind: 'new', state: 'idle', canSave: true, bleLinkOpen: true, canLeave: true })
    expect(rows).toEqual(['set-up', 'details'])
  })
})

describe('homeCardMenuRows', () => {
  it.each(printActions)('lists the full own %s menu', (state, action) => {
    expect(rowsFor({ state, hasConnection: true })).toStrictEqual([
      open,
      action,
      ...stopFor(state),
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
      ...stopFor(state),
      move,
      details,
      connection,
      separator,
      { id: 'leave', icon: 'leave', label: 'Leave', danger: true, note: 'Only Alex Example can rename or share it.' }
    ])
  })

  it('keeps Leave off until enabled', () => {
    expect(ids({ kind: 'shared' })).toEqual(['open', 'pause', 'stop', 'move', 'details'])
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
