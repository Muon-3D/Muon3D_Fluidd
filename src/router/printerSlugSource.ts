// The router needs the current printer's slug to send an old address
// (/jobs) to that printer's page (/boxwood-367a/jobs), but importing the
// printer services would close an import cycle (router → printer services →
// activate → init → router). The printer services register a source here
// instead (services/printer-pages), and the router asks it.

let source: () => string | null = () => null
let foreignSource: (slug: string | undefined) => boolean = () => false
/** A route, as far as it names a printer. */
type PrinterRoute = { params?: { printer?: string } } | null | undefined
let waitingSource: (route?: PrinterRoute) => string | null = () => null

export function setActiveSlugSource (fn: () => string | null): void {
  source = fn
}

/** The current printer's slug, or null before any printer is known. */
export function activeSlugNow (): string | null {
  return source()
}

export function setForeignSlugSource (fn: (slug: string | undefined) => boolean): void {
  foreignSource = fn
}

export function setPageWaitsSource (fn: (route?: PrinterRoute) => string | null): void {
  waitingSource = fn
}

/**
 * The name of the printer whose page is shown while another one, or none, is still the open one; null otherwise. Until
 * it is open, nothing that starts, heats or moves is sent: it would go to a printer the page does not show (KAN-13413).
 * The emergency stop never asks this: it is for the page's printer (stop-ways.ts). `route`: the component's own `$route`,
 * for a computed value.
 */
export function pageWaitsFor (route?: PrinterRoute): string | null {
  return waitingSource(route)
}

export const notOpenYet = (name: string): string => `${name} isn't open yet.`

export function foreignSlugNow (slug: string | undefined): boolean {
  return foreignSource(slug)
}
