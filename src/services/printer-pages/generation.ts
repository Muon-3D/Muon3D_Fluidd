/**
 * Counts opens (KAN-9478). Every open of a printer, from an address, the list, Try again or a dialog, bumps it; an open
 * that waits (for the service's nearby list, for a probe) stops before it switches printers when the count moved.
 * Kept apart so activate-side callers can bump it without importing the page service.
 */
let openGeneration = 0
/** Counts only the opens that may be of another printer: Try again on the one that is open is not one. */
let printerGeneration = 0

/** What gives way to an open: the search of the network (KAN-14142). */
const givesWay = new Set<() => void>()
const onLeaving = new Set<() => void>()

export function onOpenStarted (give: () => void, onExit = false): () => void {
  givesWay.add(give)
  if (onExit) onLeaving.add(give)
  return () => { givesWay.delete(give); onLeaving.delete(give) }
}

/**
 * An open is starting: whatever was waiting to open a printer is stale. Returns the new generation.
 * `again`: it goes back to the printer that is open, so what that one said about itself still holds.
 */
export function noteOpenStarted (again = false): number {
  if (!again) printerGeneration++
  givesWay.forEach(give => { try { give() } catch { /* the open goes on whatever it says */ } })
  return ++openGeneration
}

export function currentPrinterGeneration (): number {
  return printerGeneration
}

export function currentOpenGeneration (): number {
  return openGeneration
}

/** How often the person has gone to All printers. An open still on its way then leaves the page where they are. */
let toAllPrinters = 0

export function noteAllPrinters (): void {
  // KAN-14567: the banner survives this navigation. Its pending move must not.
  onLeaving.forEach(cancel => cancel())
  toAllPrinters++
  backOnOpen = false
}

/** Whether the person has come back to the open printer's page, since they last turned away from an open. */
let backOnOpen = false

export function noteBackOnOpen (back = true): void {
  backOnOpen = back
}

export function isBackOnOpen (): boolean {
  return backOnOpen
}

/** Asked right before an open changes the address: false once the person has gone to All printers since this call. */
export function sinceAllPrinters (): () => boolean {
  const at = toAllPrinters
  return () => at === toAllPrinters
}
