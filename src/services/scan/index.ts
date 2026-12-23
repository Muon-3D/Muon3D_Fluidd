/**
 * The page's scan (KAN-5409): the real sources wired into `runScan`.
 */
import { localNetworkPermission } from '@/services/muon-cloud/discovery'
import { cloudApi } from '@/services/muon-cloud/api'
import { cloudState } from '@/services/muon-cloud/state'
import { lookNearby, nearbyState, type NearbyPrinter } from '@/services/muon-ble/nearby'
import { bluetoothWhy } from '@/services/muon-ble/unavailable'
import { probeSecureApi } from '@/services/muon-cloud/connect-in-place'
import { refreshCloudNearby } from '@/services/muon-cloud/discovery'
import { parseWt } from '@/services/muon-cloud/wt'
import { dialLanPrinter, wtTargetFor } from '@/services/muon-cloud/wt-route'
import { runScan, type ScanDeps } from './scan'
import { newScanState } from './text'

import { scanState } from './state'

export * from './scan'

export { scanState }

/** The real sources. Signed out, there are no account printers to ask for. */
export function liveScanDeps (): ScanDeps {
  const canBluetooth = nearbyState.support === 'supported'
  return {
    accountPrinters: async () => {
      if (!cloudState.account) return []
      const { printers } = await cloudApi.printers()
      return printers
    },
    nearby: async () => {
      const { printers } = await cloudApi.nearby()
      return printers.map(p => ({
        printerId: p.printer_id,
        name: p.name,
        model: p.model,
        linked: !!p.linked,
        localAddrs: p.local_addrs ?? [],
        secureName: p.secure_name ?? null,
        wt: parseWt(p.wt)
      }))
    },
    // The same question an Open then asks: does Moonraker answer this page over the secure name.
    reach: async (name: string) => (await probeSecureApi(name)) === 'reached',
    reachLan: 'WebTransport' in window
      ? async printer => {
        const target = wtTargetFor(printer)
        if (!target) return false
        // The shared list, which the open that follows reads the hashes from.
        await refreshCloudNearby()
        const session = await dialLanPrinter(printer.printerId, target, undefined, { asks: true })
        session?.close()
        return !!session
      }
      : undefined,
    permission: localNetworkPermission,
    bluetooth: canBluetooth ? () => lookNearby() : null,
    bluetoothUnavailable: bluetoothWhy()?.text ?? null,
    pageHost: location.hostname
  }
}

let scanning = false

/**
 * Scans from a click. Call it straight from the click handler: Bluetooth's chooser needs that gesture.
 * Returns the printer picked in the Bluetooth chooser, if any, for the caller to open.
 */
export async function scanForPrinters (): Promise<NearbyPrinter | null> {
  if (scanning) return null
  scanning = true
  try {
    await runScan(liveScanDeps(), scanState)
    return scanState.heard
  } finally {
    scanning = false
  }
}

/** Hides the results. */
export function dismissScan () {
  Object.assign(scanState, newScanState())
}
