import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RemoteRouteLabel } from '@/services/muon-ble/link'
import { cloudState } from '@/services/muon-cloud/state'
import { remoteWarningKind } from '../route-warning'

const route = vi.hoisted(() => ({ label: 'Via Bluetooth' as RemoteRouteLabel }))
vi.mock('@/services/muon-ble/link', async importOriginal => ({
  ...await importOriginal<typeof import('@/services/muon-ble/link')>(),
  remoteRouteLabel: () => route.label
}))

const ID = '3fa9c0de'.repeat(8)

const EXPECTED: Record<RemoteRouteLabel, 'ble' | 'cloud' | null> = {
  'Via Bluetooth': 'ble',
  'Over the cloud': 'cloud',
  'Bluetooth dropped': null,
  'Not connected': null,
  'Bluetooth not connected': null,
  'Bluetooth, waiting for the printer…': 'ble',
  'Over the cloud, Bluetooth not answering': 'cloud'
}

beforeEach(() => {
  route.label = 'Via Bluetooth'
  cloudState.activePrinterId = ID
})

afterEach(() => {
  cloudState.activePrinterId = null
})

describe('remoteWarningKind (SPEC 21.12)', () => {
  it('returns null when not on a remote session', () => {
    route.label = 'Over the cloud'
    expect(remoteWarningKind(false)).toBeNull()
  })

  it.each(Object.entries(EXPECTED) as Array<[RemoteRouteLabel, 'ble' | 'cloud' | null]>)(
    'maps %s to %s',
    (label, expected) => {
      route.label = label
      expect(remoteWarningKind(true)).toBe(expected)
    }
  )
})
