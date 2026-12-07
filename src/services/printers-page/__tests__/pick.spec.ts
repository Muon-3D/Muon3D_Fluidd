import { describe, expect, it } from 'vitest'
import type { PrinterTile, TileState } from '../model'
import { pickable, type PickIntent } from '../pick'

const LABELS: Record<TileState, string> = {
  ready: 'Ready',
  printing: '42%',
  paused: 'Paused',
  error: 'Error',
  offline: 'Offline',
  unreachable: 'Unreachable',
  connecting: 'Connecting',
  reconnecting: 'Reconnecting…',
  locked: 'Wants access',
  nearby: 'Nearby',
  new: 'New'
}

function tileFor (state: TileState, label = LABELS[state]): PrinterTile {
  return {
    key: `cloud:${state}`,
    entry: {} as never,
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
})
