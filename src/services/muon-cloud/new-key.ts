/**
 * A printer that was set up again has a new key (KAN-13412).
 *
 * The key names a printer, so after a new installation the one saved here is a stranger: its entry, with the old key, is never
 * found again, and the same printer is listed beside it with the new one: "Maple" twice. What is left to go by is the printer's
 * own network name (`muon-maple-e5ca.local`), which it makes from its serial number and which no person types.
 *
 * That name proves nothing: any printer on the network can say it is called that. So nothing is ever joined by it. Only what
 * is shown changes: where the old key answers nowhere and exactly one printer that does answer has the old one's network name,
 * the two are drawn as that printer's card, with the older entry in it, and the person is asked whether it was set up again.
 *
 * Until the person has said so it is a printer nobody here knows. No sign-in, no saved access and no "Connect anyway" of the
 * older entry is used for it or sent to it, and a stop pressed on the card goes to this printer alone, by its own key. The
 * older entry keeps a row of its own in the card, with its own stop. "Yes" gives the entry the new key and deletes all that was
 * kept under the old one (forget-key.ts), once that key itself has been asked and is silent (ask-old-key.ts). "No" is about the
 * older entry as a whole: it is never asked about again, whatever new key turns up, or a stranger's printer could ask until
 * somebody says yes. As soon as the old key answers anywhere they are two printers, whatever was said.
 */
import Vue from 'vue'
import type { DirectoryEntry, NewKeyQuestion } from './directory-entry'
import { networkNames } from './same-printer'

/** What the person said of an old key and a new one of the same network name. */
export interface NewKeyAnswer { from: string, to: string, same: boolean }

export type { NewKeyQuestion } from './directory-entry'

const KEY = 'muon.newKeys'

function read (): NewKeyAnswer[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(list) ? list.filter(a => typeof a?.from === 'string' && typeof a.to === 'string' && typeof a.same === 'boolean') : []
  } catch {
    return []
  }
}

/** `heard`: old keys that answered when they were asked, though no list says so. For as long as this page is open. */
export const newKeys = Vue.observable({ answers: read(), heard: [] as string[] })

// What was said in another tab counts here at once.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', event => { if (event.key === KEY || event.key === null) newKeys.answers = read() })
}

/** `same` null: as if it had never been asked. A "No" takes the place of all that was said of the older entry. */
export function keepAnswer (from: string, to: string, same: boolean | null) {
  const rest = newKeys.answers.filter(a => a.from !== from || (same !== false && a.to !== to))
  newKeys.answers = same === null ? rest : [...rest, { from, to, same }]
  try {
    localStorage.setItem(KEY, JSON.stringify(newKeys.answers))
  } catch { /* no storage: asked again after a reload */ }
}

const OWN = /^muon-(?:m\d+-)?([a-z]+-[0-9a-f]{4})\.local\.?$/i
/**
 * The name a printer shows for itself is made from the same two parts: "Maple · E5CA", "Maple e5ca" in older software. The page
 * on control.muon3d.com is told nothing else. "Room 1234" is somebody's own name: without the dot the four have a digit and a letter.
 */
const SHOWN = /^(?:muon-)?(?:m\d+-)?([a-z]+)(?: · ([0-9a-f]{4})|[ -]((?=[a-f]*\d)(?=\d*[a-f])[0-9a-f]{4}))$/i

/** A printer's own network name without what is the same in all, "maple-e5ca". Null where it is not known beyond doubt. */
export function networkNameOf (e: DirectoryEntry): string | null {
  const only = (names: Array<string | undefined>) => {
    const all = [...new Set(names.filter((n): n is string => !!n))]
    return { some: all.length > 0, name: all.length === 1 ? all[0] : null }
  }
  const own = only([e.lan?.mdnsHost, ...e.saved.flatMap(networkNames)].map(n => OWN.exec((n ?? '').trim())?.[1].toLowerCase()))
  if (own.some) return own.name
  // Never a name a person gave it (`ownName`).
  const said = [e.lan?.name, e.beside?.name, e.cloud?.name, e.nearby?.display, e.nearby?.localName, ...e.saved.map(s => s.name)]
  return only(said.map(n => {
    const m = SHOWN.exec((n ?? '').trim())
    return m ? `${m[1]}-${m[2] ?? m[3]}`.toLowerCase() : undefined
  })).name
}

export const keyOf = (e: DirectoryEntry): string => (e.endpointId ?? e.cloud?.id ?? '').toLowerCase()

/**
 * Draws every entry whose key answers nowhere in the card of the one printer that has its network name now. `answers`: whether
 * an entry's printer is heard of now, by any way. `over`: answers that count no longer, because the old key has answered.
 * `apart`: keys of printers with one network name that all answer now.
 */
export function foldOlder (rows: DirectoryEntry[], answers: (e: DirectoryEntry) => boolean, said: NewKeyAnswer[]): { gone: Set<DirectoryEntry>, over: NewKeyQuestion[], apart: string[] } {
  const gone = new Set<DirectoryEntry>()
  const named = rows.filter(e => keyOf(e) && !e.unsure).map(e => ({ e, key: keyOf(e), name: networkNameOf(e), here: answers(e) }))
  const over = said.filter(a => a.same && named.some(n => n.key === a.from && n.here)).map(({ from, to }) => ({ from, to }))
  const apart = named.filter(n => n.here && n.name && named.some(m => m.here && m.name === n.name && m.key !== n.key)).map(n => n.key)
  for (const old of named) {
    if (said.some(a => a.from === old.key && !a.same)) continue
    if (!old.name || old.here || (old.e.section !== 'cloud' && old.e.section !== 'local')) continue
    // Two that go by the name: which of them it would be, nobody can say.
    const now = named.filter(n => n.here && n.name === old.name && n.key !== old.key)
    if (now.length !== 1 || now[0].e.health === 'locked') continue
    const [{ e, key }] = now
    // Set up, and here to be opened: one that waits for its Wi-Fi, or is only heard over Bluetooth, is a card of its own.
    if (e.section === 'found' && e.row?.action !== 'open') continue
    const answer = said.find(a => a.from === old.key && a.to === key)
    e.older = [...(e.older ?? []), old.e]
    if (!answer && !e.newKey) e.newKey = { from: old.key, to: key }
    gone.add(old.e)
  }
  return { gone, over, apart }
}
