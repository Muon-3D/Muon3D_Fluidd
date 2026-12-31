/**
 * The press of a restart, in the start-up code (KAN-15204). What is true at the press is taken here, before anything is
 * loaded. This file loads nothing: the way to the System page (lead.ts) imports it, and lead-later.ts fetches lead.ts at the
 * press, so that it is not part of the first page.
 */
import { cloudState } from '@/services/muon-cloud/state'
import { localSession } from '@/services/muon-cloud/local-session'
import { activeSlug } from '@/services/printer-pages'
import { stopShown } from '@/services/control/emergency-stop'
import { onStopPressed } from '@/services/print-start/interrupt'
import { openPrinterKey, PRINTER_CHANGED, STOP_PRESSED } from './restart'

/** `openPrinterKey` for the printer open now. The page that asks and the System page both build it here. */
export function openKeyNow (apiUrl: unknown): string | null {
  const lan = localSession.instance
  // At a plain address: the id of the printer saved there, where this page has heard it.
  const lanId = lan && lan.apiUrl === apiUrl ? lan.endpointId || lan.learnedId || null : null
  return openPrinterKey(apiUrl, cloudState.activePrinterId, lan?.endpointId, lanId)
}

/** Which printer is open, and for which account: a change while the System page loads calls the way there off. */
const openNow = (apiUrl: unknown): string =>
  JSON.stringify([activeSlug(), openKeyNow(apiUrl), cloudState.activePrinterId ?? null, cloudState.account?.id ?? null])

/**
 * What was true when a restart was pressed: the stop on show, the open printer and account, and whether the stop has been
 * pressed since (told of every press, also one that could not be sent). A sender with a wait before the way to the System
 * page (a file to save first, or this way's own file to load) takes this at the press and hands it to `leadToSystem`. It
 * must always be let go: when the wait fails or throws too. Letting go twice does nothing.
 */
export interface LeadPress {
  readonly apiUrl: unknown
  readonly stop: ReturnType<typeof stopShown>
  readonly printer: string
  stopPressed: boolean
  letGo: () => void
}

export function leadPress (apiUrl: unknown): LeadPress {
  const press: LeadPress = { apiUrl, stop: stopShown(), printer: openNow(apiUrl), stopPressed: false, letGo: () => {} }
  const off = onStopPressed(() => { press.stopPressed = true })
  press.letGo = () => { off(); press.letGo = () => {} }
  return press
}

/** Why the way to the System page is off since `press`: a stop pressed or newly on show, or another printer or account. */
export function calledOffSince (press: LeadPress): string {
  const stop = stopShown()
  if (press.stopPressed || (!!stop && stop !== press.stop)) return STOP_PRESSED
  if (openNow(press.apiUrl) !== press.printer) return PRINTER_CHANGED
  return ''
}
