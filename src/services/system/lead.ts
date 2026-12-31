import type VueRouter from 'vue-router'
import { scopedPath } from '@/router/printerPagePaths'
import { cloudState } from '@/services/muon-cloud/state'
import { localSession } from '@/services/muon-cloud/local-session'
import { activeSlug } from '@/services/printer-pages'
import { stopShown } from '@/services/control/emergency-stop'
import { onStopPressed } from '@/services/print-start/interrupt'
import { askOnSystemPage, hostPower, openPrinterKey, PRINTER_CHANGED, STOP_PRESSED, SYSTEM_NOT_OPENED, type RestartRowId } from './restart'

export { PRINTER_CHANGED, STOP_PRESSED, SYSTEM_NOT_OPENED }

export const WHICH_PRINTER = "Control doesn't know which printer this is yet. Try again in a moment."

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
 * page (a file to save first) takes this at the press and hands it to `leadToSystem`. It must always be let go: when the
 * wait fails or throws too. Letting go twice does nothing.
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

/** The guard of the latest way to the System page. A newer one takes it away: an old press never cancels a new one. */
let latestGuard: (() => void) | null = null

/**
 * Opens the System page with that row's question: the one place that takes the yes (KAN-15200). Returns '' once that
 * page is there, otherwise why nothing was asked for, to be said where it was pressed or typed (KAN-15204). `go`
 * settles when the navigation has. Where it fails the request is taken back.
 *
 * The System page can take a moment to load. Once a stop has been drawn, the page never moves by itself: a stop pressed
 * meanwhile, or another one now on show, calls the page change off just before it would happen. So does another printer
 * or account. A stop already on show at the press does not: then the person moves on from it. "The press" is `press`
 * where the sender took it earlier, otherwise now. Where something called it off before this is called, nothing is asked.
 */
export async function leadToSystem (
  router: VueRouter,
  apiUrl: unknown,
  row: RestartRowId,
  go: (path: string) => Promise<unknown> = path => router.push(path),
  given?: LeadPress
): Promise<string> {
  const press = given ?? leadPress(apiUrl)
  try {
    return await leadFrom(router, apiUrl, row, go, press)
  } finally {
    // Let go whatever the ending, also where the sender took it.
    press.letGo()
  }
}

async function leadFrom (router: VueRouter, apiUrl: unknown, row: RestartRowId, go: (path: string) => Promise<unknown>, press: LeadPress): Promise<string> {
  // Called off during the sender's own wait: nothing is asked for and the page stays.
  const before = calledOffSince(press)
  if (before) return before
  const slug = activeSlug()
  const key = slug ? null : openKeyNow(apiUrl)
  // The System page is one of a printer's pages: with no name to put in its address there is no page that could ask.
  const page = slug || (key ? router.currentRoute?.params?.printer : null)
  if (!page) return WHICH_PRINTER
  askOnSystemPage(row, slug, Date.now(), key)
  const asked = hostPower.asked
  const path = scopedPath('/system', page)
  let why = SYSTEM_NOT_OPENED
  let calledOff = ''
  latestGuard?.()
  const offGuard = router.beforeResolve?.((to, _from, next) => {
    if (to.path !== path) return next()
    calledOff = calledOffSince(press)
    if (calledOff) next(false)
    else next()
  })
  const guard = () => offGuard?.()
  latestGuard = guard
  try {
    await go(path)
    // A push can also end without an error on another page.
    if (!calledOff && router.currentRoute?.path === path) return ''
  } catch (error) {
    const { name, reason } = (error ?? {}) as { name?: string, reason?: unknown }
    // Already on it: that System page takes the request up.
    if (name === 'NavigationDuplicated') return ''
    // A guard's words for a person, where it gives any. The router's own messages are not ones.
    if (typeof reason === 'string' && reason) why = reason
  } finally {
    // Taken away whatever the ending: there, turned away, already there, or called off.
    guard()
    if (latestGuard === guard) latestGuard = null
  }
  if (calledOff) why = calledOff
  // A later press may have asked anew meanwhile: that request is not this one's to take back.
  if (hostPower.asked === asked) hostPower.asked = null
  return why
}
