import { heardRecently } from '@/services/muon-ble/heard'
import { wasJustUnlinked } from './just-unlinked'
import {
  backgroundBluetoothFor, bluetoothCarrying, bluetoothDeviceFor, bluetoothDropped, bluetoothDroppedAt, bluetoothLinkUp, bluetoothOpening
} from '@/services/muon-ble/link'
import { isPrinter, nearbyState } from '@/services/muon-ble/nearby'
import { bluetoothSupport } from '@/services/muon-ble/webBluetooth'
import type { CloudPrinter } from './api'
import type { DirectoryEntry } from './directory'
import { relaySessionUp, relaySessionUpSince } from './endpoint-hooks'
import { localRoute, type LocalRouteInput } from './local-route'
import { consolePresence } from './presence'
import { reachState } from './reachable'
import { autoRetry, routeMode, type Route, type RouteMode } from './route-choice'
import type { PrinterStatus } from './status'

export interface ConnectionFacts {
  active: DirectoryEntry['active'];
  signedIn: boolean;
  linkedMine: boolean;
  shared: boolean;
  onThisNetwork: boolean;
  relayReachable: boolean;
  relaySessionUp: boolean;
  bluetoothSupported: boolean;
  bluetoothPaired: boolean;
  bluetoothHeard: boolean;
  bleScan: { state: 'idle' | 'scan' | 'found' | 'pairing' | 'wrong' | 'timeout' | 'error', localName?: string };
  nearbyRssi: number | null;
  bluetoothCarrying: boolean;
  bluetoothParked: boolean;
  bluetoothLinkUp: boolean;
  attempt: Route | null;
  drop: { route: Route, secondsLeft: number | null, fallback?: Route[] } | null;
  sessionMode: RouteMode;
  defaultMode: RouteMode;
}

export interface ConnectionSources {
  signedIn: boolean;
  /** Inputs used by the page to offer a known local route. */
  localRouteInput?: LocalRouteInput;
  /** A status read may come from LAN or Bluetooth; relay truth comes from the endpoint hook. */
  status?: PrinterStatus;
  cloudReachable?: boolean;
  bluetoothSupported?: boolean;
  attempt?: Route | null;
  /** The reconnect controller's deadline for this printer, in epoch milliseconds. */
  retry?: { route: Route, until: number };
  preferredMode?: RouteMode;
  now?: number;
}

/** A relay session or online console presence is evidence that the remote route is up. */
export function relayRouteReachable (
  printer: DirectoryEntry['cloud'],
  sessionUp: boolean,
  cloudReachable = reachState.reachable,
  now = Date.now()
): boolean {
  return sessionUp || (cloudReachable && !!printer && consolePresence(printer, now) === 'online')
}

export function printerRelayReachable (printer: CloudPrinter): boolean {
  const id = printer.id
  const sessionUp = bluetoothDropped(id) ? relaySessionUpSince(id, bluetoothDroppedAt(id)) : relaySessionUp(id)
  return relayRouteReachable(printer, sessionUp)
}

/** Read the existing route facts without probing or starting a connection. */
export function buildConnectionFacts (entry: DirectoryEntry, sources: ConnectionSources): ConnectionFacts {
  const id = entry.endpointId ?? entry.cloud?.id
  const now = sources.now ?? Date.now()
  const nearby = entry.nearby ?? (id ? nearbyState.printers.find(printer => isPrinter(printer, id)) : undefined)
  const carrying = !!id && bluetoothCarrying(id)
  const linkUp = !!id && (bluetoothLinkUp(id) || backgroundBluetoothFor(id))
  const dropped = !!id && !!bluetoothDropped(id)
  const sessionUp = sources.signedIn && !!id &&
    (dropped ? relaySessionUpSince(id, bluetoothDroppedAt(id)) : relaySessionUp(id))
  // Just unlinked here: a probe may still say "mine" for a moment.
  const linkedMine = sources.signedIn && entry.linkedTo === 'mine' && !(!entry.cloud && wasJustUnlinked(entry.endpointId))
  const shared = sources.signedIn && entry.cloud?.shared === true
  const local = sources.localRouteInput && localRoute(sources.localRouteInput)
  const knownLocal = !!local && local.kind !== 'none' && !(local.kind === 'page' && local.unconfirmed)
  const paired = !!(nearby?.endpointId || nearby?.held || (id && bluetoothDeviceFor(id)))
  const heard = heardRecently(nearby, sources.now ?? nearbyState.now)
  const sessionMode = routeMode(id)
  const current = autoRetry.current
  const liveRetry = current && current.id === id?.toLowerCase() && sessionMode === 'auto' ? current : null
  const retry = sources.retry
  const drop = retry
    ? { route: retry.route, secondsLeft: Math.max(0, Math.ceil((retry.until - now) / 1000)) }
    : liveRetry ?? (dropped ? { route: 'ble' as const, secondsLeft: null } : null)

  return {
    active: entry.active,
    signedIn: sources.signedIn,
    linkedMine,
    shared,
    onThisNetwork: entry.active === 'local' || !!entry.host || knownLocal,
    relayReachable: (linkedMine || shared) && relayRouteReachable(entry.cloud, sessionUp, sources.cloudReachable, now),
    relaySessionUp: sessionUp,
    bluetoothSupported: sources.bluetoothSupported ?? bluetoothSupport().supported,
    bluetoothPaired: paired,
    bluetoothHeard: heard,
    bleScan: { state: 'idle' }, // TODO(E05-T22): Read the printer search state from find-printer.ts.
    nearbyRssi: null, // SPEC 21.13: develop has no advertisement RSSI until E05-T10.
    bluetoothCarrying: carrying,
    bluetoothParked: false, // E05-T21 will supply the parked-link state.
    bluetoothLinkUp: linkUp,
    attempt: sources.attempt !== undefined ? sources.attempt : id && bluetoothOpening(id) ? 'ble' : null,
    drop,
    sessionMode,
    defaultMode: sources.preferredMode ?? 'auto'
  }
}
