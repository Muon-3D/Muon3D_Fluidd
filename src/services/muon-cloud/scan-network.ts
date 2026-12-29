/**
 * Generic label used while probing which networks exist, before a specific
 * network name or subnet range is known.
 */
export const GENERIC_SCAN_NETWORK = 'this network'

/** Formats the scan progress label shown while looking for printers. */
export function formatScanNetwork (network: string, asked: number, toAsk: number): string {
  return network && toAsk ? `${network} (${asked} of ${toAsk} addresses asked)` : network
}

/**
 * Returns a network label only when it names a specific network or range,
 * omitting labels built from `GENERIC_SCAN_NETWORK` so "on this network" is not repeated.
 */
export function specificScanNetwork (label: string): string {
  const trimmed = label.trim()
  if (!trimmed || trimmed === GENERIC_SCAN_NETWORK || trimmed.startsWith(`${GENERIC_SCAN_NETWORK} (`)) return ''
  return trimmed
}
