import type VueRouter from 'vue-router'
import { scopedPath } from '@/router/printerPagePaths'
import { activeSlug } from '@/services/printer-pages'
import { calledOffSince, leadPress, openKeyNow, type LeadPress } from './press'
import { askOnSystemPage, hostPower, PRINTER_CHANGED, STOP_PRESSED, SYSTEM_NOT_OPENED, type RestartRowId } from './restart'
import { PRODUCT_FULL } from '@/services/suite/product-name'

export { PRINTER_CHANGED, STOP_PRESSED, SYSTEM_NOT_OPENED }
export { calledOffSince, leadPress, openKeyNow, type LeadPress }

export const WHICH_PRINTER = `${PRODUCT_FULL} doesn't know which printer this is yet. Try again in a moment.`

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
