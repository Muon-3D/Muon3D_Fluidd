import type { ConnectionFacts } from '@/services/muon-cloud/connection-facts'
import { AUTO_ORDER, type Route } from '@/services/muon-cloud/route-choice'

export type ConnectionKind = 'wifi' | 'bt' | 'cloud' | 'shared' | 'self'

export const CONNECTION_COPY = {
  wifi: {
    // A local connection wears the LAN glyph, not Wi-Fi (KAN-9221).
    icon: 'lan',
    label: 'Wi-Fi · this network',
    description: 'Direct on this network. Everything works: camera, uploads and every control.'
  },
  bt: {
    icon: 'bt',
    label: 'Bluetooth',
    description: 'Nearby over Bluetooth: status, Wi-Fi set-up and starting a stored job. No camera, no uploads.'
  },
  cloud: {
    icon: 'cloud',
    label: 'Cloud',
    description: 'Remote, through the MUON3D relay; needs sign-in. Everything works; the camera runs at a lower frame rate.'
  },
  shared: {
    icon: 'shared',
    label: 'Shared with you',
    description: 'Shared by its owner, through the cloud. What you can do depends on the role you were given.'
  },
  self: {
    icon: 'printer',
    label: 'This printer',
    description: 'Control is served by the printer itself (as it does today). Works with no internet, and needs no sign-in.'
  }
} as const

export const ROUTE_NAMES = { lan: 'Local network', cloud: 'Muon3D cloud', ble: 'Bluetooth' } as const

export function connectionKind (route: Route, shared: boolean): ConnectionKind {
  if (route === 'lan') return 'wifi'
  if (route === 'ble') return 'bt'
  return shared ? 'shared' : 'cloud'
}

export interface RouteIcon {
  key: Route;
  state: 'in-use' | 'available' | 'unavailable';
}

export interface RouteIconsModel {
  icons: RouteIcon[];
  label: string | null;
  offline: boolean;
}

function connectedRoute (facts: ConnectionFacts): Route | null {
  if (facts.bluetoothCarrying || (facts.bluetoothParked && facts.bluetoothLinkUp && facts.drop?.route !== 'ble')) return 'ble'
  if (facts.active === 'local') return 'lan'
  return facts.relaySessionUp ? 'cloud' : null
}

// TODO(E05-T12): Replace this with the shared connection-menu row chip computation.
function chipFor (route: Route, facts: ConnectionFacts, connected: Route | null): string {
  const attempting = facts.attempt === route
  const auto = facts.sessionMode === 'auto'
  const afterLanDrop = auto && facts.attempt === 'lan' && facts.drop?.route === 'lan'

  switch (route) {
    case 'lan':
      if (attempting) return facts.drop?.route === 'lan' ? 'Reconnecting' : 'Connecting'
      if (connected === 'lan') return 'Active'
      return facts.onThisNetwork ? 'Available' : 'Not here'
    case 'cloud':
      if (!facts.signedIn) return 'Signed out'
      if (!facts.linkedMine && !facts.shared) return 'Not linked'
      if (attempting) return 'Connecting'
      if (connected === 'cloud') return 'Active'
      if (afterLanDrop) return 'Next'
      if (auto && facts.attempt === 'lan') return 'Waiting'
      if (!facts.relayReachable) return 'Unavailable'
      return auto && connected === 'lan' ? 'Standby' : 'Available'
    case 'ble': {
      if (!facts.bluetoothSupported) return 'Not available'
      const scan = facts.bleScan.state
      if (scan === 'scan') return 'Searching…'
      if (scan === 'found' || scan === 'pairing' || scan === 'wrong') return 'Found'
      const nearby = facts.bluetoothPaired && facts.bluetoothHeard && scan !== 'timeout' && scan !== 'error'
      const held = connected === 'ble' || (facts.drop?.route !== 'ble' && (facts.bluetoothLinkUp || nearby))
      if (facts.sessionMode === 'ble' && held) return 'Held'
      if (connected === 'ble') return 'Active'
      if (attempting) return 'Connecting'
      if (afterLanDrop) return 'Then'
      if (auto && facts.attempt) return 'Waiting'
      return nearby ? 'Available' : 'Not nearby'
    }
  }
}

const LISTED_CHIPS = new Set(['Active', 'Held', 'Standby', 'Available', 'Connecting', 'Reconnecting'])

export function routeIcons (facts: ConnectionFacts): RouteIconsModel {
  const connected = connectedRoute(facts)
  // BLE takes over the live session. Keep the linked printer's other routes visible
  // even when discovery or relay presence can no longer confirm availability.
  const keepAlternatives = facts.bluetoothCarrying && facts.signedIn && (facts.linkedMine || facts.shared)
  const icons: RouteIcon[] = []
  for (const key of AUTO_ORDER) {
    if (LISTED_CHIPS.has(chipFor(key, facts, connected))) {
      icons.push({ key, state: key === connected ? 'in-use' : 'available' })
    } else if (keepAlternatives && key !== 'ble') {
      icons.push({ key, state: 'unavailable' })
    }
  }
  return {
    icons,
    label: connected && icons.some(icon => icon.state === 'in-use')
      ? CONNECTION_COPY[connectionKind(connected, facts.shared)].label
      : null,
    offline: icons.length === 0
  }
}
