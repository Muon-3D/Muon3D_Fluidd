/**
 * The press of a restart, and the way to the System page from the start-up code (KAN-15204). What is true at the press is
 * taken here, before anything is loaded; the way itself (lead.ts) is fetched only when somebody presses, so that it is not
 * part of the first page.
 */
import type VueRouter from 'vue-router'
import { cloudState } from '@/services/muon-cloud/state'
import { localSession } from '@/services/muon-cloud/local-session'
import { activeSlug } from '@/services/printer-pages'
import { stopShown } from '@/services/control/emergency-stop'
import { onStopPressed } from '@/services/print-start/interrupt'
import { openPrinterKey, PRINTER_CHANGED, STOP_PRESSED, SYSTEM_NOT_OPENED, type RestartRowId } from './restart'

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

/**
 * `leadToSystem`, loaded at the press. The press is taken before the load starts, so a stop pressed while it loads still
 * calls it off. A file that can't be fetched is said (SYSTEM_NOT_OPENED, as the caller says any other reason): nothing is
 * asked for and nothing is sent.
 */
export async function leadLater (
  router: VueRouter,
  apiUrl: unknown,
  row: RestartRowId,
  go?: (path: string) => Promise<unknown>,
  given?: LeadPress
): Promise<string> {
  const press = given ?? leadPress(apiUrl)
  let lead: typeof import('./lead')
  try {
    lead = await import('./lead')
  } catch {
    press.letGo()
    return SYSTEM_NOT_OPENED
  }
  return lead.leadToSystem(router, apiUrl, row, go, press)
}
