/**
 * The names this browser knows printers by: the account's, this network's, and those it has opened over Bluetooth. Whoever
 * knows them says so here (own-name.ts); the radio's own code knows none.
 */
export const namesHere = { list: (): string[] => [] }

/**
 * The whole name behind one the radio had no room for: `muon-m1-mape5ca` is the Maple whose last letters are e5ca. Null
 * unless exactly one fits. On 24 Dec 2026 a person who had chosen Maple read "Still connecting to the printer" (KAN-13766).
 */
export function wholeName (advertised: string | null | undefined): string | null {
  const cut = /^muon-m\d+-([a-z0-9-]{3})?([0-9a-f]{4})$/.exec((advertised ?? '').trim().toLowerCase())
  if (!cut) return null
  const [, letters = '', end] = cut
  const fits = namesHere.list().map(n => /^(.*?)\s*[·-]\s*([0-9a-f]{4})$/i.exec(n.trim()))
    .filter(m => m && m[2].toLowerCase() === end && m[1].toLowerCase().startsWith(letters) && !/^m\d+$/i.test(m[1]))
    .map(m => m![1])
  return new Set(fits.map(n => n.toLowerCase())).size === 1 ? fits[0] : null
}
