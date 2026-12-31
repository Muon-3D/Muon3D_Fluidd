/**
 * Where the emergency stop of the open printer is in the top bar (KAN-13215): the octagon only on one printer's own page,
 * where the bar shows its name, and the three-dot menu's named entry on any other page with a printer open behind. So
 * there is always exactly one. All printers has none in the bar: each card's menu has its own.
 *
 * A loading page has none either (KAN-15082, loading-page.ts), unless a stop is on its way or its outcome is still said.
 */
export type HeaderStopMode = 'octagon' | 'menu' | 'none'

export interface StopRoute {
  path?: string
  params?: Record<string, string | undefined>
  meta?: { frame?: unknown, printerIndependent?: unknown } | null
}

export function headerStopMode (route: StopRoute | undefined, printer: { open: boolean, foreign: boolean, loading?: boolean, stopping?: boolean }): HeaderStopMode {
  // Another printer's section: nothing here is about the one that is open.
  if (printer.foreign) return 'none'
  if (printer.loading && !printer.stopping) return 'none'
  const own = !!route?.params?.printer && (route.meta?.frame === 'printer' || route.meta?.printerIndependent !== true)
  if (own) return 'octagon'
  return printer.open && route?.path !== '/' ? 'menu' : 'none'
}
