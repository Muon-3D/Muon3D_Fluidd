/**
 * What a printer's name says about which printer it is (KAN-13412). One printer goes by several spellings: "Maple · E5CA"
 * on the network, `muon-maple-e5ca.local` as its address, `muon-m1-maple-e5ca` over Bluetooth, or "Maple" as somebody
 * typed it. A name is never proof: two printers can carry one. A leaf: the store reads it too.
 */
import { Globals } from '@/globals'

export interface PrinterWords {
  /** The words, lower case: "maple", "living room". */
  words: string[];
  /** The last word, lower case, when it may be the four characters of a serial number. */
  serial: string | null;
  /** Written as Control and the printers write a serial: "Maple · E5CA", `muon-maple-e5ca`. "Room 1234" is not. */
  written: boolean;
}

/** What two sets of names say of each other. */
export type NameVerdict =
  /** The same name and the same serial. */
  | 'same'
  /** The same serial under another name: renamed. */
  | 'renamed'
  /** One side carries two serials, and one of them is the other's: which it is cannot be read from the names. */
  | 'mixed'
  /** The same name, and a serial on one side at most. */
  | 'alike'
  /** One side has no name to go by. */
  | 'silent'
  /** Different names, with no serials to compare: another printer, or a name somebody gave it. */
  | 'unlike'
  /** Both end in what may be a serial, and not the same one: another printer, or "Room 1234", a name somebody typed. */
  | 'doubtful'
  /** Two printers' own network names, with different serials: two printers. */
  | 'other'

/**
 * A printer's own network name, the one place its serial is certain: MuonOS makes it from the serial, one word and four hex
 * digits, and a rename leaves it alone (`mdnsHostFor` in discovery.ts, `mdnsHostFromName` in ways-in.ts).
 */
const NETWORK_NAME = /^muon-(?:m\d+-)?[a-z]+-([0-9a-f]{4})\.local\.?$/i

const PLACEHOLDERS = ['muon3d', Globals.APP_NAME.toLowerCase()]

/** Null for no name, an app's own name, and a bare address. */
export function printerWords (name: string | null | undefined): PrinterWords | null {
  const text = (name ?? '').trim().toLowerCase().replace(/\.local\.?$/, '')
  if (!text || PLACEHOLDERS.includes(text) || /^[\d.:]+$/.test(text) || /^\[?[0-9a-f]*:[0-9a-f:]+\]?$/.test(text)) return null
  let words = text.split(/[^\p{L}\p{N}]+/u).filter(Boolean)
  if (!words.length) return null
  const last = words[words.length - 1]
  const network = words[0] === 'muon' && words.length > 2
  // "Print Cafe" ends in four hex letters too: with no digit it is a serial only in the printer's own network name.
  const serial = words.length > 1 && /^[0-9a-f]{4}$/.test(last) && (network || /\d/.test(last)) ? last : null
  if (serial) {
    words = words.slice(0, -1)
    const written = network || / · [0-9a-f]{4}$/.test(text)
    if (network) words = words.slice(1)
    if (words.length > 1 && /^m\d+$/.test(words[0])) words = words.slice(1)
    return { words, serial, written }
  }
  return { words, serial: null, written: false }
}

/** Whether it is a printer's own network name, `muon-maple-e5ca.local`: no person types one as a name. */
export const isNetworkName = (name: string | null | undefined): boolean => NETWORK_NAME.test((name ?? '').trim())

/** Whether one name is in the other as whole words: "newt" is in "newt two", never in "newton". */
function sameWords (a: string[], b: string[]): boolean {
  const [long, short] = a.length >= b.length ? [a, b] : [b, a]
  return long.some((_, i) => i + short.length <= long.length && short.every((w, j) => long[i + j] === w))
}

const ownSerials = (names: ReadonlyArray<string | null | undefined>) => names.map(n => NETWORK_NAME.exec((n ?? '').trim())?.[1]).filter(Boolean)

export function compareNames (a: ReadonlyArray<string | null | undefined>, b: ReadonlyArray<string | null | undefined>): NameVerdict {
  const read = (names: typeof a) => names.map(printerWords).filter((w): w is PrinterWords => !!w)
  const ours = read(a)
  const theirs = read(b)
  if (!ours.length || !theirs.length) return 'silent'
  const serials = (of: PrinterWords[]) => new Set(of.map(w => w.serial).filter(Boolean))
  const mine = serials(ours)
  const its = serials(theirs)
  if (mine.size && its.size) {
    const shared = (w: PrinterWords) => !!w.serial && mine.has(w.serial) && its.has(w.serial)
    if (!ours.some(shared)) return ownSerials(a).length && ownSerials(b).length ? 'other' : 'doubtful'
    // "Room 1234" twice is one name twice. Only a printer's way of writing it makes it a serial.
    if (![...ours, ...theirs].some(w => shared(w) && w.written)) {
      const whole = (w: PrinterWords) => [...w.words, w.serial ?? '']
      return ours.some(o => theirs.some(t => sameWords(whole(o), whole(t)))) ? 'alike' : 'unlike'
    }
    if (mine.size > 1 || its.size > 1) return 'mixed'
    return ours.some(o => o.serial && theirs.some(t => t.serial && o.words.join(' ') === t.words.join(' '))) ? 'same' : 'renamed'
  }
  return ours.some(o => theirs.some(t => sameWords(o.words, t.words))) ? 'alike' : 'unlike'
}
