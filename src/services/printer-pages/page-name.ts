// The frame on a page whose printer is not the open one (KAN-13817): the bar beside the stop, the tab and the rail must
// speak of the page's printer. A name or state of the open one there would be read as what the stop is for.

import { pageWaitsFor } from '@/router/printerSlugSource'
import { printerPagesState, resolveSlug } from '@/services/printer-pages'
import { activationState } from '@/services/muon-cloud/activate'
import { deviceOffline } from '@/services/connection/network'
import { NO_NAME, openPrinter } from '@/services/control/emergency-stop'
import { shownPrinterName } from '@/util/printer-name'

type Route = { params?: { printer?: string } }

/**
 * The page's printer by the very name the stop's label has (AppBar's stopTargetName), so the two never disagree; where
 * the stop has no name for it, the page's own. Null while the page's printer is the open one.
 */
export function waitingPageName (store: Parameters<typeof openPrinter>[0], route: Route): string | null {
  const waiting = pageWaitsFor(route)
  if (!waiting) return null
  const target = openPrinter(store)
  const name = target?.savedName ?? target?.name
  return name && name !== NO_NAME ? name : shownPrinterName(waiting, route.params?.printer)
}

/** Whether the page says it is opening its printer: the same cases in which PrinterOpening.vue says "Opening…". */
export function pageIsOpening (slug: string): boolean {
  const state = printerPagesState
  if ([state.looking, state.missing, state.choices?.slug, state.refused?.slug].includes(slug)) return false
  const said = state.notOpened
  const notOpened = said && (said.slug === slug || resolveSlug(slug)?.slug === said.slug) ? said : null
  // An offer to connect without encryption is its own screen, unless the printer is known not to be there.
  if (notOpened?.plain && !(notOpened.plain.reach === 'no' && activationState.error)) return false
  const error = activationState.switching ? null : notOpened?.action ? notOpened.line : activationState.error ?? notOpened?.line
  return !error || (!!notOpened?.trying && !deviceOffline())
}
