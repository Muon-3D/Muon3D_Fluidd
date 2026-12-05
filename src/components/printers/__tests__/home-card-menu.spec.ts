import { describe, expect, it } from 'vitest'
import { homeCardMenuRows, type HomeCardMenuContext } from '../home-card-menu'

const context: HomeCardMenuContext = { kind: 'own', state: 'printing', signedIn: true }
const rowsFor = (overrides: Partial<HomeCardMenuContext> = {}) => homeCardMenuRows({ ...context, ...overrides })
const ids = (overrides?: Partial<HomeCardMenuContext>) => rowsFor(overrides).map(row => row.id)

describe('homeCardMenuRows', () => {
  it('lists own printing actions in order with their exact copy and hints', () => {
    expect(rowsFor().map(row => [row.id, 'label' in row ? row.label : undefined, 'hint' in row ? row.hint : undefined])).toEqual([
      ['open', 'Open', '↵'],
      ['pause', 'Pause', 'P'],
      ['share', 'Share…', undefined],
      ['rename', 'Rename', 'F2'],
      ['move', 'Move to bench…', undefined],
      ['details', 'Details', undefined],
      ['separator', undefined, undefined],
      ['remove', 'Remove from Control', undefined]
    ])
    expect(rowsFor().at(-1)).toMatchObject({ danger: true })
  })

  it.each([
    ['paused', 'resume', 'Resume', 'P', false],
    ['idle', 'start', 'Start a print…', 'S', false],
    ['offline', 'start', 'Start', undefined, true]
  ] as const)('uses the correct print action for an own %s printer', (state, id, label, hint, disabled) => {
    const action = rowsFor({ state })[1]
    expect(action).toMatchObject({ id, label })
    expect('hint' in action ? action.hint : undefined).toBe(hint)
    expect('disabled' in action && action.disabled).toBe(disabled)
  })

  it.each([
    ['printing', 'pause'],
    ['paused', 'resume'],
    ['idle', 'start'],
    ['offline', 'start']
  ] as const)('lists shared %s actions with Leave and the owner note when enabled', (state, action) => {
    const shared = { kind: 'shared', state, ownerName: 'Alex Example', canLeave: true } as const
    expect(ids(shared)).toEqual(['open', action, 'move', 'details', 'separator', 'leave'])
    expect(rowsFor(shared).at(-1)).toMatchObject({
      label: 'Leave',
      danger: true,
      note: 'Only Alex Example can rename or share it.'
    })
  })

  it('keeps Leave off until enabled', () => {
    expect(ids({ kind: 'shared' })).toEqual(['open', 'pause', 'move', 'details'])
  })

  it.each(['printing', 'paused', 'idle', 'offline'] as const)('lists Bluetooth-only %s actions with Start disabled', state => {
    const options = { kind: 'bt-only', state } as const
    expect(ids(options)).toEqual(['open', 'start', 'move', 'details', 'separator', 'remove'])
    expect(rowsFor(options)[1]).toMatchObject({
      label: 'Start a print…',
      disabled: true,
      hint: 'Over Bluetooth, start a stored job from its page'
    })
  })

  it.each(['printing', 'paused', 'idle', 'offline'] as const)('lists found %s actions with Save when enabled', state => {
    const options = { kind: 'found', state, canSave: true, hasConnection: true } as const
    expect(ids(options)).toEqual(['open', 'save', 'details', 'connection'])
    expect(rowsFor(options)[1]).toMatchObject({ label: 'Save to this browser' })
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
