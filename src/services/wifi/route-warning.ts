import { cloudState } from '@/services/muon-cloud/state'
import { remoteRouteLabel } from '@/services/muon-ble/link'

/**
 * Which warning a network change gets when the printer is reached over a
 * managed session. Over Bluetooth the link survives a Wi-Fi or hotspot change
 * (it is its own radio); through Muon3D it rides the printer's Wi-Fi and
 * does not. Null on the printer's own network, or when nothing is connected.
 */
export function remoteWarningKind (remote: boolean): 'ble' | 'cloud' | null {
  if (!remote) return null
  const label = remoteRouteLabel(cloudState.activePrinterId)
  if (label === 'Via Bluetooth' || label === 'Bluetooth, waiting for the printer…') return 'ble'
  if (label.startsWith('Through Muon3D')) return 'cloud'
  return null
}
