import { WHY_UNSUPPORTED } from '@/services/muon-ble/unavailable'
import type { NearbySupport } from '@/services/muon-ble/nearby'
import type { Route, RouteMode } from './route-choice'

/**
 * Which ways in a printer's menus offer (KAN-2487, Jack 13 Nov).
 *
 * An explicit route omits itself while connected, except Connect locally, which
 * stays listed as the current route, checked and not clickable (I-881); Auto offers
 * every route, including its current transport, so the person can hold it explicitly.
 * Unavailable routes stay listed, greyed, with one line saying why.
 * Nothing here depends on who owns the printer: the account
 * only decides whether the Muon3D route is open to it.
 */
export type RouteItemId = 'connect-local' | 'connect-cloud' | 'connect-bluetooth'

export interface RouteMenuItem {
  id: RouteItemId;
  route: Route;
  label: string;
  icon: string;
  hint?: string;
  disabled?: boolean;
}

export interface RouteMenuFacts {
  mode: RouteMode;
  /** The route the open session is on now, or null when this printer is not open. */
  live: Route | null;
  /** What Connect locally would do from this page. */
  local: { usable: boolean, hint: string };
  /** The Muon3D route: the printer is on this account's list, and the service says it is online. */
  cloud: { listed: boolean, online: boolean };
  /** Bluetooth: this browser has it, or the printer was heard, and the printer can be told apart. */
  ble: { support: NearbySupport, heard: boolean, identified: boolean, why?: string | null };
}

/** Said when the account does not list the printer, so Muon3D cannot carry it. */
export const NOT_ON_ACCOUNT = 'Not on your account'
export const OFFLINE_IN_MUON3D = 'Not connected to the cloud'
export const NOT_IDENTIFIED = 'Not heard nearby yet'

/** Why Bluetooth cannot be used now, or null when it can. */
export function bluetoothReason (ble: RouteMenuFacts['ble']): string | null {
  if (ble.heard) return null
  if (ble.support !== 'supported') return ble.why ?? WHY_UNSUPPORTED
  return ble.identified ? null : NOT_IDENTIFIED
}

/** The routes the menu lists for a printer, in the order Local, Muon3D, Bluetooth. */
export function routeMenuItems (f: RouteMenuFacts): RouteMenuItem[] {
  const items: RouteMenuItem[] = []
  const held = f.mode === f.live ? f.live : null
  // Held on the local route it stays in the list, as the current route, so the list does not change shape (I-881).
  items.push({
    id: 'connect-local',
    route: 'lan',
    label: held === 'lan' ? 'Connected locally' : 'Connect locally',
    icon: held === 'lan' ? '$check' : '$lan',
    hint: held === 'lan' ? undefined : f.local.hint || undefined,
    disabled: held === 'lan' || !f.local.usable
  })
  // A printer that is not on this account has no Muon3D route to offer: hide it rather than grey it out (Jack, 17 Nov).
  if (held !== 'cloud' && f.cloud.listed) {
    const reason = !f.cloud.online ? OFFLINE_IN_MUON3D : undefined
    items.push({ id: 'connect-cloud', route: 'cloud', label: 'Connect over the cloud', icon: '$cloud', hint: reason, disabled: !!reason })
  }
  if (held !== 'ble') {
    const reason = bluetoothReason(f.ble)
    items.push({ id: 'connect-bluetooth', route: 'ble', label: 'Connect over Bluetooth', icon: '$bluetooth', hint: reason ?? undefined, disabled: !!reason })
  }
  return items
}
