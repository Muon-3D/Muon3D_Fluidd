/**
 * Counts opens (KAN-9478). Every open of a printer, from an address, the list, Try again or a dialog, bumps it; an open
 * that waits (for the service's nearby list, for a probe) stops before it switches printers when the count moved.
 * Kept apart so activate-side callers can bump it without importing the page service.
 */
let openGeneration = 0

/** An open is starting: whatever was waiting to open a printer is stale. Returns the new generation. */
export function noteOpenStarted (): number {
  return ++openGeneration
}

export function currentOpenGeneration (): number {
  return openGeneration
}
