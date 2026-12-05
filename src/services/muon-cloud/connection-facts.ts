import { heardRecently } from '@/services/muon-ble/heard'
import {
  bluetoothCarrying, bluetoothDeviceFor, bluetoothDropped, bluetoothDroppedAt, bluetoothLinkUp, bluetoothOpening
} from '@/services/muon-ble/link'
import { isPrinter, nearbyState, rememberedName, type NearbyPrinter } from '@/services/muon-ble/nearby'
import { advertEndpointPrefix, bluetoothSupport, type ChooserScope } from '@/services/muon-ble/webBluetooth'
import type { DirectoryEntry } from './directory'
import { relaySessionUp, relaySessionUpSince } from './endpoint-hooks'
import { localRoute, type LocalRouteInput } from './local-route'
import { consolePresence } from './presence'
import { reachState } from './reachable'
import { routeMode, type Route, type RouteMode } from './route-choice'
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
  drop: { route: Route, secondsLeft: number | null } | null;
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

function matchesChooserScope (scope: ChooserScope, id: string | undefined, nearby: NearbyPrinter | undefined): boolean {
  switch (scope.kind) {
    case 'all': return true
    case 'endpoint': return advertEndpointPrefix(nearby?.advert?.endpointPrefix ?? id) === scope.prefix
    case 'name': return (nearby ? nearby.deviceName : id && rememberedName(id)) === scope.name
  }
}

/** Read the existing route facts without probing or starting a connection. */
export function buildConnectionFacts (entry: DirectoryEntry, sources: ConnectionSources): ConnectionFacts {
  const id = entry.endpointId ?? entry.cloud?.id
  const now = sources.now ?? Date.now()
  const nearby = entry.nearby ?? (id ? nearbyState.printers.find(printer => isPrinter(printer, id)) : undefined)
  const carrying = !!id && bluetoothCarrying(id)
  const linkUp = !!id && bluetoothLinkUp(id)
  const dropped = !!id && !!bluetoothDropped(id)
  const sessionUp = sources.signedIn && !!id &&
    (dropped ? relaySessionUpSince(id, bluetoothDroppedAt(id)) : relaySessionUp(id))
  const linkedMine = sources.signedIn && entry.linkedTo === 'mine'
  const shared = sources.signedIn && entry.cloud?.shared === true
  const local = sources.localRouteInput && localRoute(sources.localRouteInput)
  const knownLocal = !!local && local.kind !== 'none' && !(local.kind === 'page' && local.unconfirmed)
  const relayPresent = !!entry.cloud && consolePresence(entry.cloud, now) === 'online'
  // Console presence is evidence of availability. An active relay route needs a relay read.
  const canReachRelay = (sources.cloudReachable ?? reachState.reachable) && relayPresent
  const paired = !!(nearby?.endpointId || nearby?.held || (id && bluetoothDeviceFor(id)))
  const heard = heardRecently(nearby, sources.now ?? nearbyState.now)
  const { choosing, choosingScope } = nearbyState
  let bleScan: ConnectionFacts['bleScan'] = { state: 'idle' }
  if (!carrying && !linkUp) {
    if (nearby && heard && !paired) {
      bleScan = { state: 'found', localName: nearby.localName }
    } else if (choosing && !heard && choosingScope && matchesChooserScope(choosingScope, id, nearby)) {
      bleScan = { state: 'scan' }
    }
  }
  const retry = sources.retry
  const drop = retry
    ? { route: retry.route, secondsLeft: Math.max(0, Math.ceil((retry.until - now) / 1000)) }
    : dropped ? { route: 'ble' as const, secondsLeft: null } : null

  return {
    active: entry.active,
    signedIn: sources.signedIn,
    linkedMine,
    shared,
    onThisNetwork: entry.active === 'local' || !!entry.host || knownLocal,
    relayReachable: (linkedMine || shared) && (sessionUp || canReachRelay),
    relaySessionUp: sessionUp,
    bluetoothSupported: sources.bluetoothSupported ?? bluetoothSupport().supported,
    bluetoothPaired: paired,
    bluetoothHeard: heard,
    bleScan,
    nearbyRssi: null, // SPEC 21.13: develop has no advertisement RSSI until E05-T10.
    bluetoothCarrying: carrying,
    bluetoothParked: false, // E05-T21 will supply the parked-link state.
    bluetoothLinkUp: linkUp,
    attempt: sources.attempt !== undefined ? sources.attempt : id && bluetoothOpening(id) ? 'ble' : null,
    drop,
    sessionMode: routeMode(id),
    defaultMode: sources.preferredMode ?? 'auto'
  }
}
