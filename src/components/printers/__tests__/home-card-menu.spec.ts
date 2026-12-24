import { describe, expect, it } from 'vitest'
import { canControlCloud, cloudControlBlocked, homeCardMenuRows, type HomeCardMenuAction, type HomeCardMenuContext } from '../home-card-menu'

const context: HomeCardMenuContext = { kind: 'own', state: 'printing', signedIn: true }
const rowsFor = (overrides: Partial<HomeCardMenuContext> = {}) => homeCardMenuRows({ ...context, ...overrides })
const ids = (overrides?: Partial<HomeCardMenuContext>) => rowsFor(overrides).map(row => row.id)

const open = { id: 'open', icon: 'open', label: 'open', hint: '↵' }
const move = { id: 'move', icon: 'move', label: 'move' }
const details = { id: 'details', icon: 'info', label: 'details' }
const connection = { id: 'connection', icon: 'wifi', label: 'connection' }
const separator = { id: 'separator' }
const remove = { id: 'remove', icon: 'trash', label: 'remove', danger: true }
/** Every menu starts with this, apart from the rest (KAN-12956, KAN-13215). */
const estop = [{ id: 'estop', icon: 'estop', label: 'emergency_stop', danger: true }, separator]

const printActions = [
  ['printing', { id: 'pause', icon: 'pause', label: 'pause', hint: 'P' }],
  ['paused', { id: 'resume', icon: 'play', label: 'resume', hint: 'P' }],
  ['idle', { id: 'start', icon: 'play', label: 'start', hint: 'S' }],
  ['offline', { id: 'start', icon: 'play', label: 'start', disabled: true }]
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
      expect(rows).toContainEqual({ id: 'start', icon: 'play', label: 'start', disabled: true, note: 'bluetooth_start' })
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
  it('starts with Emergency stop for every kind of printer, state and role, never disabled (KAN-12956)', () => {
    for (const kind of ['own', 'shared', 'bt-only', 'found'] as const) {
      for (const [state] of printActions) {
        for (const controlBlocked of [false, true]) {
          expect(rowsFor({ kind, state, controlBlocked, signedIn: false }).slice(0, 2)).toStrictEqual(estop)
        }
      }
    }
  })

  it.each(printActions)('lists the full own %s menu', (state, action) => {
    expect(rowsFor({ state, hasConnection: true })).toStrictEqual([
      ...estop,
      open,
      action,
      ...(['printing', 'paused'].includes(state) ? [{ id: 'stop', icon: 'x', label: 'stop', danger: true }] : []),
      { id: 'share', icon: 'shared', label: 'share' },
      { id: 'rename', icon: 'edit', label: 'rename', hint: 'F2' },
      move,
      details,
      connection,
      separator,
      remove
    ])
  })

  it.each(printActions)('lists the full shared %s menu with the owner note', (state, action) => {
    expect(rowsFor({ kind: 'shared', state, ownerName: 'Alex Example', hasConnection: true, canLeave: true })).toStrictEqual([
      ...estop,
      open,
      action,
      ...(['printing', 'paused'].includes(state) ? [{ id: 'stop', icon: 'x', label: 'stop', danger: true }] : []),
      move,
      details,
      connection,
      separator,
      { id: 'leave', icon: 'leave', label: 'leave', danger: true, note: 'owner_only' }
    ])
  })

  it('keeps Leave off until enabled', () => {
    expect(ids({ kind: 'shared' })).toEqual(['estop', 'separator', 'open', 'pause', 'stop', 'move', 'details'])
  })

  it.each(['printing', 'paused', 'idle', 'offline'] as const)('lists Bluetooth-only %s actions with Start disabled', state => {
    expect(rowsFor({ kind: 'bt-only', state, hasConnection: true })).toStrictEqual([
      ...estop,
      open,
      {
        id: 'start',
        icon: 'play',
        label: 'start',
        disabled: true,
        note: 'bluetooth_start'
      },
      move,
      details,
      connection,
      separator,
      remove
    ])
  })

  const found = { kind: 'found', canSave: true, hasConnection: true } as const
  const save = { id: 'save', icon: 'download', label: 'save' }

  it.each(['printing', 'paused', 'idle', 'offline'] as const)('lists the full found %s menu', state => {
    expect(rowsFor({ ...found, state })).toStrictEqual([...estop, open, save, details, connection])
  })

  it('offers a single route chooser and distinct printer details while Bluetooth is open', () => {
    expect(rowsFor({ ...found, bleLinkOpen: true })).toStrictEqual([...estop, open, save, details, connection])
  })

  it('keeps Save off until enabled', () => {
    expect(ids({ kind: 'found' })).toEqual(['estop', 'separator', 'open', 'details'])
  })

  it('places Connection after Details and before Remove', () => {
    expect(ids({ hasConnection: true }).slice(-4)).toEqual(['details', 'connection', 'separator', 'remove'])
  })

  it('puts Bluetooth disconnect and reconnect in the main menu after Details', () => {
    const connection = { ...context, hasConnection: true }
    expect(ids({ ...connection, bleLinkOpen: true }).slice(-5))
      .toEqual(['details', 'ble-disconnect', 'connection', 'separator', 'remove'])
    expect(ids({ ...connection, canReconnectBluetooth: true }).slice(-5))
      .toEqual(['details', 'retry-bluetooth', 'connection', 'separator', 'remove'])
    expect(ids({ ...connection, kind: 'found', bleLinkOpen: true })).not.toContain('ble-disconnect')
  })
})

describe('role gates before and after the menu reorder', () => {
  // Availability from the KAN-9770 menu before grouping. Stop follows the same gate as Pause.
  const before = {
    owner: { printing: ['pause', 'stop'], paused: ['resume', 'stop'], idle: ['start'], offline: ['start:disabled'] },
    operator: { printing: ['pause', 'stop'], paused: ['resume', 'stop'], idle: ['start'], offline: ['start:disabled'] },
    viewer: { printing: [], paused: [], idle: ['start'], offline: ['start:disabled'] }
  }

  it.each(['owner', 'operator', 'viewer'] as const)('preserves every visible and disabled action for %s', role => {
    for (const [state] of printActions) {
      const shared = role !== 'owner'
      const ctx: HomeCardMenuContext = {
        ...context,
        state,
        kind: shared ? 'shared' : 'own',
        canLeave: shared,
        controlBlocked: cloudControlBlocked({ role }),
        hasConnection: true,
        bleLinkOpen: true
      }
      const oldAvailability = [
        'open', ...before[role][state],
        ...(shared ? ['leave'] : ['share', 'rename', 'remove']),
        'move', 'details', 'connection', 'ble-disconnect', 'estop'
      ]
      const currentAvailability = homeCardMenuRows(ctx)
        .filter((row): row is HomeCardMenuAction => row.id !== 'separator')
        .map(row => row.disabled ? `${row.id}:disabled` : row.id)
      expect(currentAvailability.sort()).toEqual(oldAvailability.sort())
    }
  })
})
