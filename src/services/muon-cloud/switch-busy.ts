/**
 * Whether an automatic move to another connection has to wait: a stop on its way, an upload, a print start or a console
 * command. The connection is not to be torn down under any of them, whichever printer it is to. Asked by the moves
 * themselves (connect-in-place.ts, printer-pages); the emergency stop never asks it.
 */
import Vue from 'vue'
import store from '@/store'
import { stopState } from '@/services/control/emergency-stop'
import { actionsInFlight } from '@/services/http-actions'
import { startsInFlight } from '@/services/print-start/guard'

export function switchBusy (): boolean {
  const requests: Array<{ method: string }> = (Vue.$socket as { requests?: Array<{ method: string }> } | undefined)?.requests ?? []
  return stopState.phase === 'sending' || stopState.trying || (store.state.files?.uploads?.length ?? 0) > 0 ||
    !!store.state.wait?.waits?.includes('printStart') || startsInFlight() > 0 || actionsInFlight() > 0 ||
    requests.some(r => /^printer\.(print\.|gcode\.script)/.test(r.method))
}
