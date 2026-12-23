/**
 * Whether a printer has answered this browser at all (KAN-11383). The service can list a printer beside this browser
 * that is on another Wi-Fi behind the same internet connection, which this device cannot reach: a failure to reach it
 * says nothing of its signal. Only a printer that has itself answered here, in this session, can be called slow.
 */
import { discoveryState } from './discovery'
import { knownReachable, secureNameOf } from '@/services/secure-origin/hosted'

/** The printer answered this page on this network: its own probe, its status read, or its secure name reached lately. */
export function printerAnswered (printerId: string | null | undefined): boolean {
  const want = printerId?.toLowerCase()
  if (!want) return false
  if (discoveryState.found.some(l => !l.searched && l.endpointId?.toLowerCase() === want)) return true
  if (Object.keys(discoveryState.lastContact).some(k => k.toLowerCase() === want)) return true
  const beside = discoveryState.cloud.find(c => c.printerId.toLowerCase() === want)
  const name = secureNameOf({ secure_name: beside?.secureName })
  return !!name && knownReachable(name)
}
