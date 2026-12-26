/**
 * Whether an automatic move to another connection has to wait: a stop on its way, an upload, a print start or a console
 * command. The connection is not to be torn down under any of them, whichever printer it is to. Asked by the moves
 * themselves (connect-in-place.ts, printer-pages); the emergency stop never asks it.
 */
import store from '@/store'
import { stopRunning } from '@/services/control/stop-running'
import { commandsInFlight } from './commands-in-flight'

export function switchBusy (): boolean {
  return stopRunning() || (store.state.files?.uploads?.length ?? 0) > 0 || commandsInFlight(store)
}
