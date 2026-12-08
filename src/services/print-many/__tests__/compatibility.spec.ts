/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import type { DirectoryEntry } from '@/services/muon-cloud/directory'
import type { PrinterTile, TileState } from '@/services/printers-page/model'
import type { ManySummary } from '@/services/slicer-bridge/vendor/printer-client/bridge/protocol'
import {
  tilePickability,
  tileWarning,
  toManyPrinterResult,
  toManyProgress
} from '../compatibility'

const M1_SUMMARY: ManySummary = {
  printerModel: 'Muon3D M1',
  nozzleMm: 0.4,
  material: 'PLA',
  seconds: 1800
}

function makeTile (
  state: TileState = 'ready',
  entryOverrides: Partial<DirectoryEntry> = {}
): PrinterTile {
  const entry: DirectoryEntry = {
    key: 'cloud:p1',
    section: 'cloud',
    name: 'Walnut',
    endpointId: 'a'.repeat(64),
    health: state === 'ready' ? 'online' : state === 'printing' ? 'printing' : 'offline',
    detail: 'Ready',
    host: null,
    active: null,
    linkedTo: 'mine',
    saved: [],
    cloud: {
      id: 'a'.repeat(64),
      name: 'Walnut',
      model: 'M1',
      version: '1.0.0',
      linked_at: 1,
      last_seen: 2,
      online: true,
      online_since: 1,
      role: 'operator'
    },
    ...entryOverrides
  }
  return {
    key: entry.key,
    entry,
    name: entry.name,
    suffix: null,
    state,
    tone: 'ok',
    label: state === 'ready' ? 'Ready' : state === 'printing' ? 'Printing' : 'Offline',
    detail: entry.detail,
    remote: false,
    job: null,
    groupName: null
  }
}

describe('tilePickability', () => {
  it('allows a ready matching-model printer', () => {
    expect(tilePickability(makeTile('ready'), 'print', M1_SUMMARY)).toEqual({ ok: true, reason: null })
  })

  it('refuses viewer-role shared printers in every intent', () => {
    const viewer = makeTile('ready', {
      cloud: {
        id: 'a'.repeat(64),
        name: 'Shared',
        model: 'M1',
        version: '1.0.0',
        linked_at: 1,
        last_seen: 2,
        online: true,
        online_since: 1,
        role: 'viewer',
        shared: true
      }
    })
    for (const intent of ['print', 'queue', 'upload'] as const) {
      expect(tilePickability(viewer, intent, M1_SUMMARY)).toEqual({
        ok: false,
        reason: 'View only: ask the owner for print access'
      })
    }
  })

  it('disables a printing printer in print mode and allows it in queue/upload mode', () => {
    const printing = makeTile('printing')
    expect(tilePickability(printing, 'print', M1_SUMMARY)).toEqual({
      ok: false,
      reason: 'Printing: choose Queue'
    })
    expect(tilePickability(printing, 'queue', M1_SUMMARY)).toEqual({ ok: true, reason: null })
    expect(tilePickability(printing, 'upload', M1_SUMMARY)).toEqual({ ok: true, reason: null })
  })

  it('disables a different printer model with "Sliced for <model>" and allows unknown either side', () => {
    const otherModel = makeTile('ready', {
      cloud: {
        id: 'b'.repeat(64),
        name: 'Prusa MK4',
        model: 'MK4',
        version: '1.0.0',
        linked_at: 1,
        last_seen: 2,
        online: true,
        online_since: 1,
        role: 'operator'
      }
    })
    expect(tilePickability(otherModel, 'print', M1_SUMMARY)).toEqual({
      ok: false,
      reason: 'Sliced for M1'
    })

    // Unknown slice model -> allowed.
    expect(tilePickability(otherModel, 'print', { ...M1_SUMMARY, printerModel: null })).toEqual({
      ok: true,
      reason: null
    })

    // Unknown printer model -> allowed.
    const unknownPrinter = makeTile('ready', { cloud: undefined })
    expect(tilePickability(unknownPrinter, 'print', M1_SUMMARY)).toEqual({
      ok: true,
      reason: null
    })

    // Foreign ("Other brands") printer with no model is disabled with "Sliced for M1".
    const foreign = makeTile('ready', {
      section: 'foreign',
      cloud: undefined,
      foreign: {
        record: {
          id: 'f1',
          name: 'Other',
          kind: 'prusa',
          model: '',
          formFactor: 'bed-slinger',
          via: 'direct',
          host: '192.168.1.90',
          apiUrl: 'http://192.168.1.90'
        } as any,
        status: null
      }
    })
    expect(tilePickability(foreign, 'print', M1_SUMMARY)).toEqual({
      ok: false,
      reason: 'Sliced for M1'
    })
  })
})

describe('tileWarning', () => {
  it('returns null when loaded material and nozzle match or are unknown', () => {
    expect(tileWarning(M1_SUMMARY, { nozzleMm: 0.4, material: 'PLA' })).toBeNull()
    expect(tileWarning(M1_SUMMARY, { nozzleMm: null, material: null })).toBeNull()
    expect(tileWarning({ ...M1_SUMMARY, nozzleMm: null, material: null }, { nozzleMm: 0.6, material: 'PETG' })).toBeNull()
  })

  it('returns a setupFit warning when material or nozzle differs', () => {
    expect(tileWarning(M1_SUMMARY, { nozzleMm: 0.4, material: 'PETG' })).toBe(
      'PETG loaded. This print was sliced for PLA.'
    )
    expect(tileWarning(M1_SUMMARY, { nozzleMm: 0.6, material: 'PLA' })).toBe(
      '0.6 mm nozzle. This print was sliced for 0.4 mm.'
    )
  })
})

describe('bridge progress and result mapping', () => {
  it('maps SendStep phases to valid protocol ManyProgress entries', () => {
    expect(toManyProgress('k1', 'Walnut', { phase: 'checking' })).toEqual({
      key: 'k1',
      name: 'Walnut',
      phase: 'waiting',
      sent: null,
      total: null
    })
    expect(toManyProgress('k1', 'Walnut', { phase: 'uploading', sent: 1200, total: 1000 })).toEqual({
      key: 'k1',
      name: 'Walnut',
      phase: 'uploading',
      sent: 1000,
      total: 1000
    })
    expect(toManyProgress('k1', 'Walnut', { phase: 'queuing' })).toEqual({
      key: 'k1',
      name: 'Walnut',
      phase: 'queueing',
      sent: null,
      total: null
    })
    expect(toManyProgress('k1', 'Walnut', {
      phase: 'done',
      result: { key: 'k1', name: 'Walnut', outcome: 'failed', error: { kind: 'offline', message: 'Offline' } }
    })).toEqual({
      key: 'k1',
      name: 'Walnut',
      phase: 'failed',
      sent: null,
      total: null
    })
  })

  it('maps SendResult outcomes and error kinds to protocol ManyPrinterResult', () => {
    expect(toManyPrinterResult({
      key: 'k1',
      name: 'Walnut',
      outcome: 'started',
      path: 'benchy.gcode'
    })).toEqual({ key: 'k1', name: 'Walnut', outcome: 'started' })

    expect(toManyPrinterResult({
      key: 'k2',
      name: 'Oak',
      outcome: 'failed',
      error: { kind: 'unconfirmed', message: "Uploaded; the printer didn't confirm the start: check it" }
    })).toEqual({
      key: 'k2',
      name: 'Oak',
      outcome: 'failed',
      error: { kind: 'timeout', message: "Uploaded; the printer didn't confirm the start: check it" }
    })

    expect(toManyPrinterResult({
      key: 'k3',
      name: 'Birch',
      outcome: 'failed',
      error: { kind: 'forbidden', message: "You don't have access to print on it any more" }
    })).toEqual({
      key: 'k3',
      name: 'Birch',
      outcome: 'failed',
      error: { kind: 'denied', message: "You don't have access to print on it any more" }
    })
  })
})
