import type VueRouter from 'vue-router'
import { scopedPath } from '@/router/printerPagePaths'
import { cloudState } from '@/services/muon-cloud/state'
import { localSession } from '@/services/muon-cloud/local-session'
import { activeSlug } from '@/services/printer-pages'
import { askOnSystemPage, hostPower, openPrinterKey, type RestartRowId } from './restart'

export const WHICH_PRINTER = "Control doesn't know which printer this is yet. Try again in a moment."

export const SYSTEM_NOT_OPENED = "Control couldn't open the System page. Try again."

/** `openPrinterKey` for the printer open now. The page that asks and the System page both build it here. */
export function openKeyNow (apiUrl: unknown): string | null {
  const lan = localSession.instance
  // At a plain address: the id of the printer saved there, where this page has heard it.
  const lanId = lan && lan.apiUrl === apiUrl ? lan.endpointId || lan.learnedId || null : null
  return openPrinterKey(apiUrl, cloudState.activePrinterId, lan?.endpointId, lanId)
}

/**
 * Opens the System page with that row's question: the one place that takes the yes (KAN-15200). Returns '' once that
 * page is there, otherwise why nothing was asked for, to be said where it was pressed or typed (KAN-15204). `go`
 * settles when the navigation has. Where it fails the request is taken back.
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
  try {
    await go(path)
    // A push can also end without an error on another page.
    if (router.currentRoute?.path === path) return ''
  } catch (error) {
    const { name, reason } = (error ?? {}) as { name?: string, reason?: unknown }
    // Already on it: that System page takes the request up.
    if (name === 'NavigationDuplicated') return ''
    // A guard's words for a person, where it gives any. The router's own messages are not ones.
    if (typeof reason === 'string' && reason) why = reason
  }
  // A later press may have asked anew meanwhile: that request is not this one's to take back.
  if (hostPower.asked === asked) hostPower.asked = null
  return why
}
