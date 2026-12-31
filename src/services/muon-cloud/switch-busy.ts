/**
 * An automatic move waits for set-up. Every switch here waits for a stop, an upload, a print start or a console
 * command. The connection is not to be torn down under any of them, whichever printer it is to. Asked by the moves
 * themselves (connect-in-place.ts, printer-pages); the emergency stop never asks it.
 */
import { setupHolds, type ConnectionAction } from '@/services/muon-setup/connection'
import store from '@/store'
import { stopRunning } from '@/services/control/stop-running'
import { commandsInFlight } from './commands-in-flight'

export function switchBusy (action?: ConnectionAction): boolean {
  return setupHolds(action) || stopRunning() || (store.state.files?.uploads?.length ?? 0) > 0 || commandsInFlight(store)
}
