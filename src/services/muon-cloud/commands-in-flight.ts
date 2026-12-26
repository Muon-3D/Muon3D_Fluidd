/**
 * A print start, a console command or another action this page has sent and waits for. One list for whoever must not cut
 * it off: an automatic move to another connection (switch-busy.ts) and leaving the page (control/leaving-loses.ts).
 */
import Vue from 'vue'
import { actionsInFlight } from '@/services/http-actions'
import { startsInFlight } from '@/services/print-start/guard'

interface WaitStore { state: { wait?: { waits?: string[] } } }

export function commandsInFlight (store: WaitStore | undefined): boolean {
  const requests: Array<{ method: string }> = (Vue.$socket as { requests?: Array<{ method: string }> } | undefined)?.requests ?? []
  return !!store?.state.wait?.waits?.includes('printStart') || startsInFlight() > 0 || actionsInFlight() > 0 ||
    requests.some(r => /^printer\.(print\.|gcode\.script)/.test(r.method))
}
