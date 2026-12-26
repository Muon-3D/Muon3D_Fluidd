/**
 * How this browser is connected to the printer on the page, in the words every place uses.
 *
 * KAN-13413: after a reload of a page that was open over Bluetooth nothing was connected, and the corner said "Connected
 * locally" in green: with no connection through Muon3D's session, a local one was taken for granted. A route is named
 * only while there is one, and only for the printer the page is about.
 */
import type { RootState } from '@/store/types'
import { networkRouteLabel } from '@/services/hotspot/model'
import { cloudState } from '@/services/muon-cloud/state'
import { byAddressLabel } from '@/services/muon-cloud/direct-address-state'
import { remoteRouteLabel } from '@/services/muon-ble/link'

export const NOT_CONNECTED = 'Not connected'

/** The printer answers: its live connection is up, or it has answered and wants its sign-in. */
export function localConnectionUp (state: Pick<RootState, 'config' | 'socket' | 'auth'>): boolean {
  if (!state.config?.apiUrl) return false
  if (state.socket?.open) return true
  return !!state.socket?.apiConnected && state.auth?.authenticated === false
}

/**
 * `remote`: through Muon3D's session (the cloud, or Bluetooth). `elsewhere`: the page is another printer's than the one
 * that is connected.
 */
export function routeLabel (state: Pick<RootState, 'config' | 'socket' | 'auth'>, remote: boolean, elsewhere = false): string {
  if (elsewhere) return NOT_CONNECTED
  if (remote) return remoteRouteLabel(cloudState.activePrinterId)
  if (!localConnectionUp(state)) return NOT_CONNECTED
  return byAddressLabel(state.config.apiUrl) || networkRouteLabel()
}
