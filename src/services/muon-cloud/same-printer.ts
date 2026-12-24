/**
 * Which printer an old saved entry is (KAN-13412).
 *
 * The key (EndpointId) names a printer: the same key is the same printer, whatever its address. An entry saved before
 * Control kept the key has only an address and a name. While the printer stayed at that address it was recognised there,
 * and nobody wrote its key down; once it moved to another network the entry was a second printer, "Not found on this
 * network", beside the real one.
 *
 * An emergency stop pressed on an entry goes to the key it holds, so an entry is given a key without asking only when:
 * - one printer answers, or is listed, at the entry's own address, and its name or its serial is the one saved, with no
 *   other printer known that it fits as well; or
 * - one printer elsewhere has the entry's name AND serial, no other claims them, and that printer has proved itself: its own
 *   key has answered this browser, or holds its link to Muon3D, which lists it on this network now.
 * Another serial, by both printers' own network names, is another printer: never, and no question. Where nothing tells (no
 * name was saved, the printer gives none, two fit, or the names differ and one may be a nickname), the person is asked, once.
 * Addresses pass from printer to printer, and every start and stop goes to whoever got the key. Until it is answered an entry
 * with a printer at its address is shown, opened and stopped as that printer, as it always was, and only a key for its stop is
 * saved.
 *
 * Only the person's "No" ever holds a stop back from the entry's address. Nothing worked out here does.
 *
 * The old address goes along as a memory: a stop is sent there only once the printer there says it is this one.
 */
import type { InstanceConfig } from '@/store/config/types'
import { compareNames, isNetworkName, printerWords, type NameVerdict } from './printer-names'
import { idText, idTexts } from './ids'
import { provesItself } from './ways-in'

/** A printer whose key is known, from every list that names it. */
export interface KeyedPrinter {
  /** Its EndpointId, lower case. */
  id: string;
  /** What to call it in a question. */
  shown: string;
  /** Its names by its account, by Muon3D or as saved with its key. */
  names: string[];
  /** Names only heard: over plain HTTP, or in a Bluetooth advert. Good enough to ask, never to join. */
  heard: string[];
  /** Where it answers or is listed now. */
  hostsNow: string[];
  /** Where it was saved with its key. */
  hostsSaved: string[];
  /** Its secure name: the certificate belongs to its key. */
  secureNames: string[];
  proven: boolean;
  /** Seen now, by any way: worth asking about. */
  present: boolean;
}

export interface SamePrinterQuestion {
  saved: InstanceConfig;
  /** The printer it may be. */
  id: string;
  name: string;
  /** Where the entry was saved. */
  host: string;
  /** `there`: that printer is at the entry's address now. `named`: so it is, and calls itself something else. `moved`: it is somewhere else. */
  why: 'there' | 'named' | 'moved';
}

export interface WhichPrinter {
  id: string | null;
  /** The key may be saved with the entry. False with an `id`: it goes by that printer for now, unsaved. */
  sure: boolean;
  /** The printer its emergency stop goes to as well meanwhile, and nothing else does. */
  stopId: string | null;
  /**
   * The `id` comes from another entry saved at the same address, or the `stopId` from a printer elsewhere that has only the name
   * somebody gave this entry: a stop goes by it only once the address has named exactly that printer.
   */
  guess?: true;
  question: SamePrinterQuestion | null;
}

const NOBODY = { id: null, sure: false, stopId: null, question: null }

function urlOf (apiUrl: string): URL | null {
  try { return new URL(apiUrl) } catch { return null }
}

/** Every name an entry was saved with. A `.local` address is the printer's own name; the name itself may be anything typed. */
export function savedNames (s: InstanceConfig): string[] {
  const host = urlOf(s.apiUrl)?.hostname ?? ''
  return [(s.ownName ?? s.name ?? '').replace(/\.local\.?$/i, ''), s.mdnsHost, host.endsWith('.local') ? host : ''].filter((n): n is string => !!n)
}

/** The printer's own network name, where the entry was saved with it: the only serial of an entry that nobody can have typed. */
export const networkNames = (s: InstanceConfig): string[] => [s.mdnsHost, urlOf(s.apiUrl)?.hostname].filter((n): n is string => isNetworkName(n))

/** Whether the entry was saved with the very network name of the printer that goes by `names`: nobody typed it, on either side. */
export const byNetworkName = (s: InstanceConfig, names: ReadonlyArray<string | null | undefined>): boolean =>
  compareNames(networkNames(s), names.filter(isNetworkName)) === 'same'

/** Two names that do not make one entry by themselves: another serial, or what may be one. A name alone may be a nickname. */
export const apart = (v: NameVerdict): boolean => v === 'other' || v === 'doubtful'

/** Whether two entries are to stay two, by what may be their serials. */
export function differentPrinters (a: InstanceConfig, b: InstanceConfig): boolean {
  return apart(compareNames(savedNames(a), savedNames(b)))
}

const deniedOf = (s: InstanceConfig): string[] => idTexts(s.notSame)

/** Whether `names` carry another serial than the entry was saved with: two printers. */
const otherSerial = (s: InstanceConfig, names: ReadonlyArray<string | null | undefined>) => compareNames(savedNames(s), names) === 'other'

/** Whether the entry `s`, without a key, may still be the printer `id` that goes by `names`: neither the person nor a serial says no. */
export function mayBe (s: InstanceConfig, id: string, names: ReadonlyArray<string | null | undefined>): boolean {
  return !deniedOf(s).includes(idText(id)) && !otherSerial(s, names)
}

/**
 * For an entry without a key: the key of the printer last met at its address, until the person has said. Its emergency stop
 * goes that way as well as to its address, never instead, and it never says the entry's own printer has stopped.
 */
export function stopIdOf (s: InstanceConfig | null | undefined): string | null {
  const id = !s?.endpointId && typeof s?.stopId === 'string' && s.stopId.toLowerCase()
  return id && !deniedOf(s!).includes(id) ? id : null
}

/**
 * Where the entry `s` is in the list. Two can be saved at one address, so an answer or a key is never written to the first one
 * there. The list may have been read again since the page took `s` from it: then only where no other could be meant. -1 else.
 */
export function entryIn (list: InstanceConfig[], s: InstanceConfig): number {
  const at = list.indexOf(s)
  if (at >= 0) return at
  const key = (i: InstanceConfig) => idText(i.endpointId)
  const here = list.filter(i => i.apiUrl === s.apiUrl && key(i) === key(s))
  const marked = here.filter(i => !!s.stopMark && i.stopMark === s.stopMark)
  const named = here.filter(i => i.name === s.name && i.ownName === s.ownName)
  const alike = marked.length ? marked : named.length ? named : here
  return alike.length === 1 ? list.indexOf(alike[0]) : -1
}

/**
 * The change that keeps, or with null forgets, the key an entry is only stopped by. `guess`: that printer was never met at its
 * address. `own`: it is that printer's by the entry's own network name.
 */
export function stopBy (s: InstanceConfig, id: string | null, guess?: true, own?: true) {
  return { apiUrl: s.apiUrl, sameAs: '', entry: s, changes: { stopId: id ?? undefined, stopGuess: guess, stopOwn: own } }
}

const MATCHES: NameVerdict[] = ['same', 'renamed', 'alike']

/** Whether what is known of another printer fits an entry at least as well as `by` does: a serial counts for more than a name. */
const fitsToo = (by: NameVerdict, other: NameVerdict) => (by === 'alike' ? MATCHES : MATCHES.slice(0, 2)).includes(other)

/**
 * Whether the printer `id`, which answered at the address of the keyless entry `s` and goes by `names`, is by name or
 * serial the one saved there, and no other in `known` is.
 */
export function isTheOneSaved (s: InstanceConfig, id: string, names: ReadonlyArray<string | null | undefined>, known: Array<{ id: string, names: string[] }>): boolean {
  const denied = deniedOf(s)
  const by = compareNames(savedNames(s), names)
  return !denied.includes(idText(id)) && MATCHES.includes(by) &&
    !known.some(k => idText(k.id) !== idText(id) && !denied.includes(idText(k.id)) && fitsToo(by, compareNames(savedNames(s), k.names)))
}

/** When an entry was saved before an open wrote its own time to it, so that a page still knows it for its own (printer-pages). */
const before = new WeakMap<InstanceConfig, number | undefined>()
export const noteOpened = (s: InstanceConfig) => { before.set(s, s.savedAt) }
export const savedBefore = (s: InstanceConfig): number | undefined => before.has(s) ? before.get(s) : s.savedAt

const added = new Set<string>()

/** An entry that is being made by this very open is no memory of another printer: it takes the key of whoever answers. */
export const noteAdded = (apiUrl: string) => { added.add(apiUrl) }
export const addedNow = (apiUrl: string) => added.has(apiUrl)
export const noteAnswered = (apiUrl: string) => { added.delete(apiUrl) }

/**
 * Which of `printers` the entry `s`, saved without a key, is.
 * `live`: Control's connection is to it now, so only what is at that very address can say who it is.
 * `answered`: something without a key answers at its address, so it is not elsewhere.
 * `at`: the key that answers at its address, when several are listed there.
 */
export function whichPrinter (s: InstanceConfig, printers: KeyedPrinter[], o: { live?: boolean, answered?: boolean, at?: string | null } = {}): WhichPrinter {
  const found = decide(s, printers, o)
  return { ...found, stopId: found.id ?? found.stopId }
}

function decide (s: InstanceConfig, printers: KeyedPrinter[], o: { live?: boolean, answered?: boolean, at?: string | null }): WhichPrinter {
  const url = urlOf(s.apiUrl)
  if (!url) return NOBODY
  const denied = deniedOf(s)
  const names = savedNames(s)
  const verdicts = printers.filter(p => !denied.includes(p.id)).map(p => ({
    p,
    by: compareNames(names, p.names),
    heard: compareNames(names, [...p.names, ...p.heard])
  }))
  const ask = (p: KeyedPrinter, why: SamePrinterQuestion['why']) =>
    ({ ...NOBODY, question: s.temporary || s.discovered || addedNow(s.apiUrl) ? null : { saved: s, id: p.id, name: p.shown, host: url.host, why } })
  const is = (p: KeyedPrinter) => ({ ...NOBODY, id: p.id, sure: true })

  // A secure name is one key's: that printer's, or nobody's that is known here. Its name is not asked about either: a stop
  // goes to a secure name without a question.
  if (url.protocol === 'https:') {
    const own = verdicts.filter(v => v.p.secureNames.includes(url.hostname))
    return own.length === 1 ? is(own[0].p) : NOBODY
  }

  const now = verdicts.filter(v => v.p.hostsNow.includes(url.host))
  const here = now.length ? now : verdicts.filter(v => v.p.hostsSaved.includes(url.host))
  const able = here.filter(v => !apart(v.heard))
  const best = [able.filter(v => v.heard === 'same'), able.filter(v => MATCHES.includes(v.heard)), able].find(l => l.length)
  if (best) {
    const one = best.find(v => v.p.id === o.at?.toLowerCase()) ?? best[0]
    const sure = best.length === 1 && MATCHES.includes(one.heard) && !verdicts.some(v => v !== one && fitsToo(one.heard, v.heard))
    if (sure) return is(one.p)
    if (one.heard !== 'unlike') return { ...ask(one.p, 'there'), id: one.p.id, ...(now.length ? {} : { guess: true as const }) }
    // Another name is shown as that printer only where it answers at this address now. That Muon3D lists it there, or that it
    // was saved there too, leaves two entries.
    return { ...ask(one.p, 'named'), id: one.p.id === o.at?.toLowerCase() ? one.p.id : null }
  }
  // Another printer by what may be only a name somebody typed: asked. Two entries until then, and its stop goes to its address.
  const doubtful = here.find(v => v.heard === 'doubtful')
  const nobody = doubtful ? ask(doubtful.p, 'named') : NOBODY
  // At this page's own address only the printer there can say who it is, and a stop goes there without a question.
  if (o.live || provesItself(s.apiUrl)) return nobody

  const claims = verdicts.filter(v => v.heard === 'same')
  if (claims.length === 1 && claims[0].by === 'same' && claims[0].p.proven) return is(claims[0].p)
  // Its name and serial, and nobody else's: not proven yet, so not joined, but its stop need not go to a dead address alone.
  // By the serial in its own network name. A name may be typed: then only if the address names that very printer.
  const stopId = claims.length === 1 ? claims[0].p.id : null
  const own = !!stopId && ['same', 'renamed'].includes(compareNames(networkNames(s), [...claims[0].p.names, ...claims[0].p.heard]))
  const guess = stopId && !own ? { guess: true as const } : {}
  if (!o.answered) {
    const order: NameVerdict[] = ['same', 'renamed', 'mixed', 'alike']
    for (const want of order) {
      const maybe = verdicts.find(v => v.heard === want && v.p.present)
      if (maybe) return { ...ask(maybe.p, 'moved'), stopId, ...guess }
    }
  }
  return { ...nobody, stopId, ...guess }
}

/**
 * The change to the saved entry once it is known, or the person has said, that it is printer `id`. With what the printer calls
 * itself (`name`), a different name the person gave it is kept as theirs.
 */
export function sameAs (s: InstanceConfig, id: string, name?: string) {
  const own = s.ownName ?? s.name
  const theirs = !!name && !!printerWords(own) && ['unlike', 'renamed', 'doubtful'].includes(compareNames([own], [name]))
  return { apiUrl: s.apiUrl, sameAs: '', entry: s, changes: { endpointId: id, ...(theirs ? { ownName: own } : {}) } }
}

/** The name a person gave the printer these entries are, where it is another than its own. */
export function ownNameOf (saved: InstanceConfig[]): string | undefined {
  return saved.find(s => s.endpointId && printerWords(s.ownName))?.ownName
}

/** The person said it is another printer: kept with the entry, so it is not asked again. */
export function notSameAs (s: InstanceConfig, id: string) {
  return { apiUrl: s.apiUrl, sameAs: '', entry: s, changes: { notSame: [...new Set([...(s.notSame ?? []), id])] } }
}
