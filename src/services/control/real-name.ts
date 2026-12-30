/**
 * What counts as a printer's real name: one list and one rule, for where a stop goes and for what confirms it (KAN-14344).
 * Only two real names that differ tell two printers apart. Without one there is nothing to tell them apart by: the stop goes.
 */
import { Globals } from '@/globals'
import { shownPrinterName } from '@/util/printer-name'

/** Said where no printer's name is known. */
export const NO_NAME = 'the printer'

/** Names a printer has before anyone gives it one: the product's, the apps' own, and those its software starts with. */
const DEFAULT_NAMES = [
  NO_NAME, 'printer', 'm1', 'muon m1', 'muon3d', 'muon3d m1',
  Globals.APP_NAME.toLowerCase(), 'mainsail', 'klipper', 'moonraker', 'localhost'
]

/** A printer's name as a line about it says it: the first of `names` that is one, never the apps' own word. */
export const spokenName = (...names: Array<string | null | undefined>): string =>
  names.map(name => typeof name === 'string' ? name.trim() : '').find(name => name && name.toLowerCase() !== Globals.APP_NAME.toLowerCase()) ?? NO_NAME

/** What of a saved entry says which printer it is. */
export interface SavedEntry { apiUrl: string, name?: string, mdnsHost?: string | null, endpointId?: string | null, stopMark?: string }

/** The name as the header says it, from `slug` too. The product's own name is no printer's. */
export function stopName (name: string | null | undefined, slug?: string): string {
  // Saved data may be damaged, and a name is read before the first send: nothing here may throw.
  const shown = shownPrinterName(typeof name === 'string' ? name : '', slug)
  return shown && shown !== Globals.PRODUCT_NAME ? shown : NO_NAME
}

/** An address as a name is compared with it. */
const asWritten = (text: unknown) => (typeof text === 'string' ? text : '').trim().toLowerCase().replace(/\/+$/, '')

/** Every usual way of writing where an entry is: Control may show one as its name. */
function addressForms (entry: SavedEntry): string[] {
  const forms = [entry.apiUrl, entry.mdnsHost ?? '']
  try {
    const url = new URL(entry.apiUrl)
    forms.push(url.hostname, url.host, url.hostname.replace(/^\[|\]$/g, ''))
  } catch { /* not a full address: as it is written is all there is */ }
  return forms.map(asWritten).filter(Boolean)
}

/** Whether it is written as an address, whosever it is: a full one, a network name, or numbers. */
const isAddress = (text: string) => /^[a-z]+:\/\//.test(text) || /\.local\.?(:\d+)?$/.test(text) ||
  /^\d{1,3}(\.\d{1,3}){3}(:\d+)?$/.test(text) || /^\[?[0-9a-f]*:[0-9a-f]*:[0-9a-f:.]*\]?(:\d+)?$/.test(text)

/** A printer's own name, to compare with another's: '' for none, a default one, or an address. */
export function realName (entry: SavedEntry | undefined): string {
  const written = asWritten(entry?.name)
  if (!entry || !written || isAddress(written) || addressForms(entry).includes(written)) return ''
  const shown = stopName(entry.name).trim().toLowerCase()
  return DEFAULT_NAMES.includes(shown) ? '' : shown
}

/** The names rule, the only one: two saved printers are different ones only where both have a real name and the names differ. */
export function namesDiffer (a: SavedEntry | undefined, b: SavedEntry | undefined): boolean {
  const [one, two] = [realName(a), realName(b)]
  return !!one && !!two && one !== two
}

/** Whether both have a real name, and it is the same one. */
export function sameName (a: SavedEntry | undefined, b: SavedEntry | undefined): boolean {
  const name = realName(a)
  return !!name && name === realName(b)
}
