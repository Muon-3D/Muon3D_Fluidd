/**
 * One quiet second try for a press on "Connect over Bluetooth" (KAN-13413). Said by whoever opens the printer
 * (muon-cloud/activate.ts), used by the dial (muon-cloud/iroh.ts). A poll or a reconnection by itself never has one.
 */

/** The printer being opened right now, while its dial may still be tried once more by itself. */
let secondTryFor: string | null = null

/** An open over Bluetooth has begun: its dial has one quiet second try. Null: it is over, or the person went elsewhere. */
export function allowSecondTry (printerId: string | null): void {
  secondTryFor = printerId?.toLowerCase() ?? null
}

/** Whether this dial may be tried once more. True once for each open. */
export function takeSecondTry (printerId: string): boolean {
  const may = secondTryFor === printerId.toLowerCase()
  if (may) secondTryFor = null
  return may
}
