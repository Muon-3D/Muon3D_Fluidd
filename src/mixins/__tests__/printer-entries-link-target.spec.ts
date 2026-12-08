/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 *
 * I-880 / KAN-9191: Link to my account resolves the printer the way Connect locally does.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import PrinterEntriesMixin from '../printer-entries'
import { discoveryState } from '@/services/muon-cloud/discovery'
import type { DirectoryEntry } from '@/services/muon-cloud/directory'

type Fn = (this: unknown, ...a: unknown[]) => unknown
const methods = (PrinterEntriesMixin as unknown as { options: { methods: Record<string, Fn> } }).options.methods

const entry = (over: Partial<DirectoryEntry> = {}): DirectoryEntry => ({
  key: 'local:p1',
  section: 'local',
  name: 'Boxwood',
  endpointId: 'p1',
  health: 'online',
  detail: '',
  host: null,
  active: null,
  linkedTo: 'none',
  saved: [],
  ...over
} as unknown as DirectoryEntry)

const link = (e: DirectoryEntry) => {
  const c = { askAction: methods.askAction }
  return (methods.localActions.call(c, e) as Array<{ id: string, disabled?: boolean, hint?: string }>).find(a => a.id === 'link')!
}

beforeEach(() => {
  discoveryState.cloud = []
  discoveryState.cloudChecked = true
})

describe('Link to my account resolves like Connect locally (I-880)', () => {
  it('the LAN probe found it: enabled', () => {
    expect(link(entry({ host: '192.168.1.20' }))).toMatchObject({ disabled: false })
  })

  it('no probe host but the service lists it beside this browser: enabled', () => {
    discoveryState.cloud = [{ printerId: 'p1', name: 'Boxwood', model: 'M1', linked: false, localAddrs: ['192.168.1.20'] }]
    expect(link(entry())).toMatchObject({ disabled: false, hint: undefined })
  })

  it('no probe host but connected locally now: enabled, at the live address', () => {
    const e = entry({ active: 'local', saved: [{ apiUrl: 'http://192.168.1.20:7125' }] as never })
    expect(link(e)).toMatchObject({ disabled: false })
  })

  it('nothing resolves it: disabled, "Not found on this network"', () => {
    expect(link(entry())).toMatchObject({ disabled: true, hint: 'Not found on this network' })
  })
})
