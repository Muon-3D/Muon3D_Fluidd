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
 * Opens the System page with that row's question: the one place that takes the yes (KAN-15200). Returns '' once that
 * page is there, otherwise why nothing was asked for, to be said where it was pressed or typed (KAN-15204). `go`
 * settles when the navigation has. Where it fails the request is taken back.
 *
 * The System page can take a moment to load. Once a stop has been drawn, the page never moves by itself: a stop pressed
 * meanwhile, or another one now on show, calls the page change off just before it would happen. So does another printer
 * or account. A stop already on show at the press does not: then the person moves on from it.
 */
export async function leadToSystem (
  router: VueRouter,
  apiUrl: unknown,
  row: RestartRowId,
  go: (path: string) => Promise<unknown> = path => router.push(path)
): Promise<string> {
  const slug = activeSlug()
  const key = slug ? null : openKeyNow(apiUrl)
  // The System page is one of a printer's pages: with no name to put in its address there is no page that could ask.
  const page = slug || (key ? router.currentRoute?.params?.printer : null)
  if (!page) return WHICH_PRINTER
  askOnSystemPage(row, slug, Date.now(), key)
  const asked = hostPower.asked
  const path = scopedPath('/system', page)
  let why = SYSTEM_NOT_OPENED
  const stopAtPress = stopShown()
  const printerAtPress = openNow(apiUrl)
  let stopPressed = false
  let calledOff = ''
  // Told of every press on the stop, also one that could not be sent.
  const offStop = onStopPressed(() => { stopPressed = true })
  const offGuard = router.beforeResolve?.((to, _from, next) => {
    if (to.path !== path) return next()
    const stop = stopShown()
    if (stopPressed || (!!stop && stop !== stopAtPress)) calledOff = STOP_PRESSED
    else if (openNow(apiUrl) !== printerAtPress) calledOff = PRINTER_CHANGED
    if (calledOff) next(false)
    else next()
  })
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
    offStop()
    offGuard?.()
  }
  if (calledOff) why = calledOff
  // A later press may have asked anew meanwhile: that request is not this one's to take back.
  if (hostPower.asked === asked) hostPower.asked = null
  return why
}
