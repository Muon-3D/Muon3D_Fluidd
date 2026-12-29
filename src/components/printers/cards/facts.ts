/** Gathers what quiet.ts judges from what the page already holds. It sends nothing and waits for nothing. */
import { cloudState } from '@/services/muon-cloud/state'
import { foreignRegistry } from '@/services/foreign-printers/registry'
import { stopMarks, stopState } from '@/services/control/emergency-stop'
import { stopRunning } from '@/services/control/stop-running'
import { everyTile } from '@/services/printers-page/grid'
import type { PrintersPage } from '@/services/printers-page/model'
import type { QuietFacts } from './quiet'

export interface StoreLike { state: any, getters: Record<string, any> }

export function factsOf (page: PrintersPage, store: StoreLike): QuietFacts {
  const account = cloudState.account
  return {
    listed: cloudState.ready && (!account || !!cloudState.printersAsOf) && !foreignRegistry.loading && !foreignRegistry.unreadable,
    stop: stopState.phase !== 'idle' || stopRunning() ||
      Object.keys(stopMarks.failed).length > 0 || Object.keys(stopMarks.stopped).length > 0,
    tiles: [...page.printingNow, ...everyTile(page)],
    cloud: cloudState.status,
    open: store.state.socket?.open
      ? {
          connected: true,
          ready: !!store.getters['printer/getKlippyReady'],
          state: String(store.getters['printer/getPrinterState'] ?? '').toLowerCase(),
          print: String(store.state.printer?.printer?.print_stats?.state ?? '').toLowerCase(),
          heaters: store.getters['printer/getHeaters'] ?? []
        }
      : { connected: false, ready: false, state: '', print: '', heaters: [] },
    now: Date.now()
  }
}
