import type VueRouter from 'vue-router'
import { scopedPath } from '@/router/printerPagePaths'
import { cloudState } from '@/services/muon-cloud/state'
import { localSession } from '@/services/muon-cloud/local-session'
import { activeSlug } from '@/services/printer-pages'
import { askOnSystemPage, openPrinterKey, type RestartRowId } from './restart'

export const WHICH_PRINTER = "Control doesn't know which printer this is yet. Try again in a moment."

/** `openPrinterKey` for the printer open now. The page that asks and the System page both build it here. */
export const openKeyNow = (apiUrl: unknown): string | null =>
  openPrinterKey(apiUrl, cloudState.activePrinterId, localSession.instance?.endpointId)

/**
 * Opens the System page with that row's question: the one place that takes the yes (KAN-15200). Returns '' when it led
 * there, otherwise why nothing was asked for, to be said where it was pressed or typed (KAN-15204).
 */
export function leadToSystem (
  router: VueRouter,
  apiUrl: unknown,
  row: RestartRowId,
  go: (path: string) => void = path => { router.push(path).catch(() => {}) }
): string {
  const slug = activeSlug()
  const key = slug ? null : openKeyNow(apiUrl)
  // The System page is one of a printer's pages: with no name to put in its address there is no page that could ask.
  const page = slug || (key ? router.currentRoute?.params?.printer : null)
  if (!page) return WHICH_PRINTER
  askOnSystemPage(row, slug, Date.now(), key)
  go(scopedPath('/system', page))
  return ''
}
