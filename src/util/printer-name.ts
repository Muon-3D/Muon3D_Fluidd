import { Globals } from '@/globals'

export interface PrinterNameParts {
  /** The name people use: Boxwood, Workshop One. */
  name: string;
  /** The four characters that tell two printers of one name apart (367A), when the name has them. */
  suffix: string | null;
}

/** `muon-boxwood-367a`, and the Bluetooth name with the model in it, `muon-m1-maple-e5ca` (KAN-12957). */
const MUON_NAME = /^muon-(?:m\d+-)?([a-z0-9][a-z0-9-]*)-([0-9a-f]{4})$/i
const SLUG_NAME = /^([a-z][a-z0-9]*(?:-[a-z0-9]+)*)-([0-9a-f]{4})$/
/** How discovery names a printer it found: "Boxwood · 367A", or "Boxwood · 367a" when it was heard over Bluetooth. */
const SPACED_NAME = /^(.*\S) · ([0-9A-F]{4}|[0-9a-f]{4})$/

export function titleWords (words: string): string {
  return words.split('-').filter(Boolean).map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')
}

/**
 * A printer's name as the header and the switcher show it. A Muon3D
 * printer's network name (muon-boxwood-367a), its address (boxwood-367a) or
 * the name discovery gives it (Boxwood · 367A) becomes Boxwood with 367A
 * beside it; a name someone typed stays as typed.
 */
export function printerNameParts (raw: string): PrinterNameParts {
  const text = raw.trim()
  const spaced = SPACED_NAME.exec(text)
  if (spaced) return { name: spaced[1], suffix: spaced[2].toUpperCase() }
  const m = MUON_NAME.exec(text) ?? SLUG_NAME.exec(text)
  if (!m) return { name: text, suffix: null }
  return { name: titleWords(m[1]), suffix: m[2].toUpperCase() }
}

/**
 * A printer's name inside a sentence: "Maple", never its network name
 * (muon-m1-maple-e5ca, muon-maple-e5ca.local) or its address form. A name
 * someone typed stays as typed: `voron-2401` has the shape of an address form,
 * so four digits alone are only taken off a network name (muon-…) or a .local one.
 */
export function spokenName (raw: string): string {
  const text = raw.trim()
  const bare = text.replace(/\.local\.?$/i, '')
  if (bare === text && !MUON_NAME.test(bare) && /^[a-z0-9-]+-[0-9]{4}$/.test(bare)) return bare
  return printerNameParts(bare).name || raw
}

/**
 * The name with the four characters that tell two printers of one name apart
 * ("Maple · E5CA"), where a person has to pick between them or remove one.
 */
export function distinctName (raw: string): string {
  const { name, suffix } = printerNameParts(raw.trim().replace(/\.local\.?$/i, ''))
  return suffix ? `${name} · ${suffix}` : name || raw
}

/** Keep the tab, heading and printer switch in sync even without a reply. */
export function shownPrinterName (displayName: string, slug?: string): string {
  const name = displayName.trim()
  return printerNameParts(name && name !== Globals.PRODUCT_NAME ? name : slug || name).name
}
