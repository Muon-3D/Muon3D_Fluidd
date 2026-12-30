import { describe, expect, it } from 'vitest'
import type { DirectoryEntry } from '@/services/muon-cloud/directory'
import type { PrinterTile, TileState } from '../model'
import { pickable, type PickIntent } from '../pick'

const LABELS: Record<TileState, string> = {
  ready: 'Ready',
  printing: '42%',
  paused: 'Paused',
  error: 'Error',
  offline: 'Offline',
  unconfirmed: 'Not reachable from here',
  unreachable: 'Unreachable',
  connecting: 'Connecting',
  reconnecting: 'Reconnecting…',
  locked: 'Wants access',
  nearby: 'Nearby',
  here: 'On this network',
  new: 'New'
}

function tileFor (state: TileState, label = LABELS[state], entry: Partial<DirectoryEntry> = {}): PrinterTile {
  return {
    key: `cloud:${state}`,
    entry: entry as DirectoryEntry,
    name: `Printer ${state}`,
    suffix: null,
    state,
    tone: 'ok',
    label,
    detail: '',
    remote: false,
    job: null,
    groupName: null
  }
}

const INTENTS: PickIntent[] = ['print', 'queue', 'upload']

const EXPECTED: Record<TileState, Record<PickIntent, { ok: boolean, reason: string | null }>> = {
  ready: {
    print: { ok: true, reason: null },
    queue: { ok: true, reason: null },
    upload: { ok: true, reason: null }
  },
  printing: {
    print: { ok: false, reason: 'Printing: choose Queue' },
    queue: { ok: true, reason: null },
    upload: { ok: true, reason: null }
  },
  paused: {
    print: { ok: false, reason: 'Paused: choose Queue' },
    queue: { ok: true, reason: null },
    upload: { ok: true, reason: null }
  },
  error: {
    print: { ok: false, reason: 'Error' },
    queue: { ok: false, reason: 'Error' },
    upload: { ok: false, reason: 'Error' }
  },
  offline: {
    print: { ok: false, reason: 'Offline' },
    queue: { ok: false, reason: 'Offline' },
    upload: { ok: false, reason: 'Offline' }
  },
  unconfirmed: {
    print: { ok: false, reason: 'Not reachable from here' },
    queue: { ok: false, reason: 'Not reachable from here' },
    upload: { ok: false, reason: 'Not reachable from here' }
  },
  unreachable: {
    print: { ok: false, reason: 'Unreachable' },
    queue: { ok: false, reason: 'Unreachable' },
    upload: { ok: false, reason: 'Unreachable' }
  },
  connecting: {
    print: { ok: false, reason: 'Connecting…' },
    queue: { ok: false, reason: 'Connecting…' },
    upload: { ok: false, reason: 'Connecting…' }
  },
  here: {
    print: { ok: false, reason: 'Connecting…' },
    queue: { ok: false, reason: 'Connecting…' },
    upload: { ok: false, reason: 'Connecting…' }
  },
  reconnecting: {
    print: { ok: false, reason: 'Connecting…' },
    queue: { ok: false, reason: 'Connecting…' },
    upload: { ok: false, reason: 'Connecting…' }
  },
  locked: {
    print: { ok: false, reason: 'Ask for access' },
    queue: { ok: false, reason: 'Ask for access' },
    upload: { ok: false, reason: 'Ask for access' }
  },
  nearby: {
    print: { ok: false, reason: 'Connect over Bluetooth first' },
    queue: { ok: false, reason: 'Connect over Bluetooth first' },
    upload: { ok: false, reason: 'Connect over Bluetooth first' }
  },
  new: {
    print: { ok: false, reason: 'Set up first' },
    queue: { ok: false, reason: 'Set up first' },
    upload: { ok: false, reason: 'Set up first' }
  }
}

describe('pickable (TileState x PickIntent)', () => {
  const states = Object.keys(EXPECTED) as TileState[]

  for (const state of states) {
    for (const intent of INTENTS) {
      it(`${state} with intent ${intent}`, () => {
        expect(pickable(tileFor(state), intent)).toEqual(EXPECTED[state][intent])
      })
    }
  }

  it('defaults intent to print', () => {
    expect(pickable(tileFor('ready'))).toEqual({ ok: true, reason: null })
    expect(pickable(tileFor('printing'))).toEqual({ ok: false, reason: 'Printing: choose Queue' })
  })

  it('uses the tile own label for error, offline and unreachable', () => {
    expect(pickable(tileFor('error', 'Thermal fault'), 'queue')).toEqual({ ok: false, reason: 'Thermal fault' })
    expect(pickable(tileFor('offline', 'Switched off'), 'upload')).toEqual({ ok: false, reason: 'Switched off' })
    expect(pickable(tileFor('unreachable', 'Timed out'), 'print')).toEqual({ ok: false, reason: 'Timed out' })
  })

  it('refuses explicit viewer role for every intent, while allowing operator and undefined roles', () => {
    const baseCloud = { id: 'p1', name: 'Elder', model: 'M1', version: '1', linked_at: 0, last_seen: 0, online: true, online_since: null }
    const viewerReady = tileFor('ready', 'Ready', { cloud: { ...baseCloud, role: 'viewer' } })
    const viewerPrinting = tileFor('printing', '42%', { cloud: { ...baseCloud, role: 'viewer' } })
    const operatorReady = tileFor('ready', 'Ready', { cloud: { ...baseCloud, role: 'operator' } })
    const undefinedRoleReady = tileFor('ready', 'Ready', { cloud: { ...baseCloud } })

    for (const intent of INTENTS) {
      expect(pickable(viewerReady, intent)).toEqual({ ok: false, reason: 'View only: ask the owner for print access' })
      expect(pickable(viewerPrinting, intent)).toEqual({ ok: false, reason: 'View only: ask the owner for print access' })
      expect(pickable(operatorReady, intent)).toEqual({ ok: true, reason: null })
      expect(pickable(undefinedRoleReady, intent)).toEqual({ ok: true, reason: null })
    }
  })

  it('blocks unlinked Bluetooth-only found printers until route is bluetooth', () => {
    const baseRow = { key: 'ble:1', name: 'Alder', host: null, meta: 'Set up · nearby', status: 'nearby', linked: false, canLink: false }
    const nearbyInfo = tileFor('ready', 'Ready', {
      section: 'found',
      host: null,
      row: { ...baseRow, action: 'nearby-info' }
    })
    const openBtUnlinked = tileFor('ready', 'Ready', {
      section: 'found',
      host: null,
      row: { ...baseRow, action: 'open-bluetooth' }
    })
    const openBtLinked = tileFor('ready', 'Ready', {
      section: 'found',
      host: null,
      route: 'bluetooth',
      row: { ...baseRow, action: 'open-bluetooth' }
    })
    const lanFound = tileFor('ready', 'Ready', {
      section: 'found',
      host: '192.168.1.37',
      row: { ...baseRow, host: '192.168.1.37', action: 'open' }
    })

    for (const intent of INTENTS) {
      expect(pickable(nearbyInfo, intent)).toEqual({ ok: false, reason: 'Connect over Bluetooth first' })
      expect(pickable(openBtUnlinked, intent)).toEqual({ ok: false, reason: 'Connect over Bluetooth first' })
      expect(pickable(openBtLinked, intent)).toEqual({ ok: true, reason: null })
      expect(pickable(lanFound, intent)).toEqual({ ok: true, reason: null })
    }
  })
})
