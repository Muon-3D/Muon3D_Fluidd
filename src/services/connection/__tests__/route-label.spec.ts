/**
 * KAN-13413: on 24 Dec 2026 a page that had been open over Bluetooth was loaded again. Nothing was connected any more, and
 * the corner said "Connected locally" in green.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { cloudState } from '@/services/muon-cloud/state'
import { hotspotState } from '@/services/hotspot/model'
import { NOT_CONNECTED, routeLabel } from '../route-label'

const state = (over: { apiUrl?: string, open?: boolean, apiConnected?: boolean, authenticated?: boolean } = {}) => ({
  config: { apiUrl: over.apiUrl ?? 'http://192.168.1.20' },
  socket: { open: over.open ?? false, apiConnected: over.apiConnected ?? true },
  auth: { authenticated: over.authenticated ?? true }
}) as any

afterEach(() => { cloudState.activePrinterId = null })

describe('the route in the corner names a connection only while there is one (KAN-13413)', () => {
  it.each([
    ['nothing was ever opened', state({ apiUrl: '' })],
    ['the printer is still being asked, or does not answer', state()]
  ])('%s: "Not connected", never "Connected locally"', (_what, now) => {
    expect(routeLabel(now, false)).toBe(NOT_CONNECTED)
  })

  it('a printer that was open over Bluetooth before the page was loaded again', () => {
    cloudState.activePrinterId = 'ab'.repeat(32)
    expect(routeLabel(state({ apiUrl: '' }), true)).toBe(NOT_CONNECTED)
  })

  it('a page of a printer that is not the connected one', () => {
    expect(routeLabel(state({ open: true }), false, true)).toBe(NOT_CONNECTED)
  })

  it.each([
    ['its live connection is up', state({ open: true })],
    ['it has answered and wants its sign-in', state({ authenticated: false })]
  ])('%s: connected', (_what, now) => {
    hotspotState.stations = null
    expect(routeLabel(now, false)).toBe('Connected locally')
  })
})
