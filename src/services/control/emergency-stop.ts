/**
 * The one way an emergency stop is pressed in Control (KAN-12607): the toolbar, the key, the palette, a typed M112, the
 * file editor, the printer's framed screen and the no-access screen all end in `sendStop`.
 *
 * A press ends in one of three ways the person can see (StopNotice.vue), and never in silence:
 * - stopped: the printer it was pressed for answered that it stopped. Over the living socket, when that socket has said it
 *   is that printer since it opened (`askWhoTheSocketIs`), or, where Control knows no id at all, on its answer alone
 *   unless it opened again since it was known who is there. From an address, only once it is known in this press;
 * - sending: on its way, for at most FAIL_AFTER_MS;
 * - failed: said loudly, with what to do now and a Try again that sends at once.
 *
 * The open socket carries it, in the same tick as the press, and every other way there is goes out beside it at once
 * (stop-ways.ts): a weak link can hold the socket for seconds (KAN-9748). The first answer wins and cancels the rest.
 * A press is cancelled at CANCEL_AFTER_MS: a stop must never land minutes later, in the next print.
 *
 * There is no role, route or setting check here, and there must not be: the printer decides (KAN-12440).
 */
import Vue from 'vue'
import { forgetAddresses, keptFor, knownThere, noteAnotherThere, noteSeen, seenThere } from './connection-proof'
import { notePrintInterrupted } from '@/services/print-start/interrupt'
import { SocketActions } from '@/api/socketActions'
import { requestRefused } from '@/services/managed-transport/refusal'
import { PRINTER_SOCKET_OPEN, RequestExpired } from '@/services/managed-transport/types'
import { isTransportApiUrl } from '@/services/muon-cloud/origin'
import { Globals } from '@/globals'
import { shownPrinterName } from '@/util/printer-name'
import { currentPrinterGeneration } from '@/services/printer-pages/generation'

/** After another way confirmed, how long the socket has to answer before it is let go of. */
export const SOCKET_GRACE_MS = 1000
/** With no answer by now the person is told, loudly, that the stop did not reach the printer. */
export const FAIL_AFTER_MS = 2000
/** What is still under way then gets until now. After this nothing of the press is ever sent. */
export const CANCEL_AFTER_MS = 6000
/** The same for a press that asks its address first: the question there stays open this long (KAN-13648). */
export const ASKS_FOR_MS = 10_000
/** Between two tries of one way: doubling from the first to the last, so a press never hammers the Muon3D service. */
const RETRY_MS = 300
const MAX_RETRY_MS = 1200
/** How often a press looks for a socket that came back. */
const SOCKET_LOOK_MS = 100
/** How long an answer to "who is at this address" stands. The network can drop and return with another printer there. */
const WHO_STANDS_MS = 1000
/** How long, in all, a stop's answer over the socket holds the other ways up until it is known who gave it. */
const WHO_LIMIT_MS = 1500
/** How long after the press the questions of who answered may hold anything back, all of them together. */
export const HOLD_MS = 1500

/**
 * What one try came to. `stopped` only on the printer's own word. `refused`: it answered, and will not do it for this
 * caller. `error`: it answered, but could not do it now. `lost`: no answer.
 */
export type StopAnswer = 'stopped' | 'refused' | 'error' | 'lost'

/** What a way says while it is still at work, for the notice's words to be true. */
export interface StopReport {
  /** The stop is leaving this device: from now on nobody may say it did not reach the printer. */
  sent: () => void;
  /** The printer has answered that it will not take it, though the way has more to try. */
  refused: () => void;
  /** Something this way sent got no refusal and no answer that stopped it: it may have arrived. */
  unanswered?: () => void;
  /** It answered that it stopped, at an address that did not say who it is: never counted as stopped. */
  unsure?: (address: string) => void;
  /** Whether the stop is already confirmed: a way still connecting asks right before it sends. */
  needless?: () => boolean;
  /** Refused at its door, so nothing was sent: the address would not even say who it is, and has not proved itself. */
  shut?: () => void;
}

/** One way to the printer besides the open socket. */
export interface StopWay {
  /** Must send nothing once `signal` has aborted. */
  send: (signal: AbortSignal, report?: StopReport) => Promise<StopAnswer>;
  /**
   * Set when it reaches whatever printer has this address now. That may be another one (KAN-9809), so an answer counts only
   * once it is known who gave it. The other ways reach a printer by its own key, which no other printer has.
   */
  address?: string;
  /** It may come to nothing: no connection held yet, an address not listed yet, or one another printer named last. */
  maybe?: boolean;
}

interface StoreLike {
  state: { config?: { apiUrl?: string }, socket?: { stalled?: boolean } };
  getters?: Record<string, any>;
}

/** Which printer a stop is for. Fixed when it is pressed, before any question, so it can only ever stop that one. */
export interface StopTarget {
  /** Its EndpointId, when Control knows it. */
  id: string | null;
  /** The address Control has it open at, or '' when it is known only by its id. */
  apiUrl: string;
  name: string;
  /** What this browser saved it as. `name` is what the printer at the address calls itself, which may be another one. */
  savedName?: string;
  /** Null for a printer Control does not have open (the no-access screen). */
  store: StoreLike | null;
  /** Its id as it is known by now, for one pressed before the id was learned. */
  lateId?: () => string | null;
  /** `apiUrl` is the address the page is on, so its open socket is this printer's whatever id is held for it. */
  openAddress?: boolean;
  /** A card's printer at a plain address: it must say it is this one before anything is sent there (KAN-9809). */
  moved?: boolean;
  /** The saved printers, where there is no `store` to read them from (a card's press). */
  saved?: () => unknown;
}

export interface StopRoutes {
  /** The printer Control's connection is to: its id, null when Control does not know it or has none, and its saved name. */
  connected: () => { id: string | null, savedName?: string, slug?: string };
  /**
   * The printer of the page that is showing, when that is not the one Control is connected to (it is still opening).
   * Null when nothing says which printer that is; undefined when the page is the connected printer's, or no printer's.
   */
  pagePrinter: () => StopTarget | null | undefined;
  ways: (target: StopTarget) => StopWay[];
  /**
   * Whether this id is a printer this browser knows. One it doesn't, at a known printer's address, may be that printer
   * installed afresh. Left out: every other id counts as another printer.
   */
  knows?: (id: string) => boolean;
  /** Whether the last printer that named itself at `apiUrl` is another one than `id` and `onPage`, and known here. */
  anotherLastAt?: (id: string, apiUrl: string, onPage?: string) => boolean;
  /** What that printer is called here, '' for nothing. */
  nameLastAt?: (apiUrl: string) => string;
  /** Asks who is at `apiUrl`. Bounded, and never rejects. `other` only when that printer itself says it is not `id`. */
  whoIsAt: (apiUrl: string, id: string) => Promise<{ who: 'this' | 'unknown' } | { who: 'other', name: string | null, id?: string }>;
}

let routes: StopRoutes | null = null

/** App.vue hands in the other ways (stop-ways.ts). Not imported here: this file is under every component's mixin. */
export function useStopRoutes (other: StopRoutes | null) {
  routes = other
  forgetAddresses()
}

/**
 * `refused` is only a printer's own proven refusal. `unreached`: nothing was sent, and no way is left to try. `unsent`: the
 * press itself could not send (stopNotSent). `taken`: nothing was sent, as another printer named itself last at its address.
 */
export type StopFailure = 'unreachable' | 'unreached' | 'taken' | 'unconfirmed' | 'refused' | 'elsewhere' | 'unproven' | 'unsent'

/** What StopNotice shows. */
export const stopState = Vue.observable({
  phase: 'idle' as 'idle' | 'sending' | 'stopped' | 'failed' | 'none',
  printerName: '',
  /** Failed, and what was already under way may still get there, until CANCEL_AFTER_MS. */
  trying: false,
  why: null as StopFailure | null,
  /** Control had no open connection to the printer when it was pressed. */
  offline: false,
  /** The address the press was for, '' for a printer only reached by its key. */
  apiUrl: '',
  /** That address has shown, or named itself as, this printer since this page last changed network. */
  proven: false,
  /** Another printer, now at this one's address, took the stop: its name, or 'another printer'. */
  otherPrinter: null as string | null,
  /** The printer that took it there has an id nobody here knows: perhaps the one meant, installed afresh. Never "Stopped". */
  newIdentity: false,
  /** The name that printer gave, '' where it gave none of its own. */
  newName: '',
  /** That id is known here: the page shows another printer of this browser or account at the address. */
  newKnown: false,
  /** Nothing of the press has left this device so far. */
  nothingSent: false,
  /** The address that took the stop, when it is not known to be this printer's, or answered as another one. */
  sentTo: '',
  /** The open socket had named another printer, so it got no stop and was closed. */
  socketOther: false,
  /** The name of the other printer that is known here and was the last to answer at the address: '' for none. */
  there: ''
})

type Said = { id: string, name: string }
/** Who each open socket said it is, asked over that socket. A new or re-opened connection starts with nothing. */
const socketSaid = new WeakMap<object, Said>()
/** The question still open on a socket. */
const socketAsking = new WeakMap<object, Promise<Said | undefined>>()
type Again = () => void
/** A socket whose answer was taken as "Stopped" before it had named itself: looked at again when it does. */
const unnamed = new WeakMap<object, Again>()
/** Who the first socket to each address said it is, until the person opens a printer anew. */
const firstSaid = new Map<string, { id: string, generation: number }>()

/** The id this page's own socket named at `apiUrl`: the page's printer, where Control knows no id of its own. */
function knownAt (apiUrl: string): string | undefined {
  const known = firstSaid.get(apiUrl)
  return known && known.generation === currentPrinterGeneration() ? known.id : undefined
}

/** The socket opened or closed: what it said before no longer counts. */
export function forgetSocket () {
  const connection = Vue.$socket?.connection
  if (!connection) return
  socketSaid.delete(connection)
  socketAsking.delete(connection)
  unnamed.delete(connection)
  // An answer it gave before this is not explained by what it says after.
  for (const press of live) press.heard(connection, null)
}

/**
 * Asks the open socket who it is, once it is signed in. A question it refuses, or a printer that cannot say, leaves it
 * unproven, and it is asked again when a stop needs it.
 */
export function askWhoTheSocketIs (apiUrl = ''): Promise<Said | undefined> {
  const connection = Vue.$socket?.connection
  if (!connection) return Promise.resolve(undefined)
  const open = socketAsking.get(connection)
  if (open) return open
  // From here only the answer to this question counts, not what it said before.
  socketSaid.delete(connection)
  const asking: Promise<Said | undefined> = new Promise(resolve => resolve(SocketActions.serverMuonIdentity())).then(answer => {
    const identity = answer as { endpoint_id?: unknown, display?: unknown, name?: unknown } | undefined
    const id = typeof identity?.endpoint_id === 'string' ? identity.endpoint_id.trim().toLowerCase() : ''
    // Opened again meanwhile: this answer is the old one's.
    if (!id || socketAsking.get(connection) !== asking) return undefined
    const name = [identity?.display, identity?.name].find((n): n is string => typeof n === 'string' && n.trim() !== '')
    const said = { id, name: name?.trim() ?? '' }
    socketSaid.set(connection, said)
    // It has named itself at that address.
    if (apiUrl && !isTransportApiUrl(apiUrl)) noteSeen(id, apiUrl)
    if (apiUrl && !knownAt(apiUrl)) firstSaid.set(apiUrl, { id, generation: currentPrinterGeneration() })
    for (const press of [...live]) press.heard(connection, said)
    try {
      unnamed.get(connection)?.()
    } catch (error) {
      console.error('Emergency stop: the notice could not be put right', error)
    }
    unnamed.delete(connection)
    return said
  }).catch((): undefined => undefined)
  socketAsking.set(connection, asking)
  asking.then(() => { if (socketAsking.get(connection) === asking) socketAsking.delete(connection) })
  return asking
}

export type StopOutcome = 'stopped' | 'failed'

/**
 * Printers page (KAN-12733): the cards that say "NOT stopped", each with the printer its press was for. A confirmation
 * from that printer takes the mark away, whoever sent the stop and however late it comes.
 */
export const stopMarks = Vue.observable({
  failed: {} as Record<string, StopTarget>,
  /** The cards that say "Stopped" for a moment: the notice follows only the last press. */
  stopped: {} as Record<string, boolean>
})

/** How long a card says "Stopped". */
export const CARD_STOPPED_MS = 6000

/** Which printer each card's "Stopped" is said of. */
const stoppedCards = new Map<string, StopTarget>()

export function markStopped (key: string, target?: StopTarget) {
  if (target) stoppedCards.set(key, target)
  Vue.delete(stopMarks.failed, key)
  Vue.set(stopMarks.stopped, key, true)
  setTimeout(() => Vue.delete(stopMarks.stopped, key), CARD_STOPPED_MS)
}

interface Press {
  target: StopTarget;
  /** The printer has stopped, by this press or another one: nothing more of this one is sent. */
  stopped: (overMuon3dSocket?: boolean) => void;
  /** A socket said who it is, or (null) was opened again: what became of the stop it had answered before. */
  heard: (connection: object, said: Said | null) => void;
}

const live = new Set<Press>()
/** The press the notice is about: the last one. */
let shown: Press | null = null

/**
 * Whether any press may still be sending, whichever printer the notice is about: after a second printer's stop, `stopState`
 * says nothing of the first one's. Asked before a connection is taken down (switch-busy.ts, bluetooth-way.ts); a stop never
 * asks it. A press ends by itself within CANCEL_AFTER_MS, or ASKS_FOR_MS where it asks first.
 */
export function stopRunning (): boolean {
  return live.size > 0
}

/** The printer Control's own connection is to, whatever page is showing. */
function connectedPrinter (store: StoreLike): StopTarget | null {
  const apiUrl = store.state.config?.apiUrl ?? ''
  const { id, savedName, slug } = routes?.connected() ?? { id: null, savedName: undefined, slug: undefined }
  // Muon3D's placeholder address names no printer: with no id there is none.
  if (!apiUrl || (isTransportApiUrl(apiUrl) && !id)) return null
  const saved = savedName ? stopName(savedName) : NO_NAME
  const shownName = stopName(store.getters?.['config/getDisplayName'] as string | undefined, slug)
  // The header's name, else the one it is saved under, as its card shows it.
  const name = shownName !== NO_NAME ? shownName : saved
  return { id, apiUrl, name, ...(saved !== NO_NAME ? { savedName: saved } : {}), store }
}

/** The printer a stop pressed now is for: the one whose page it is, else the one Control is connected to. Null for none. */
export function openPrinter (store: StoreLike): StopTarget | null {
  const page = routes?.pagePrinter()
  return page === undefined ? connectedPrinter(store) : page
}

/** Said where no printer's name is known. */
export const NO_NAME = 'the printer'

/** Names a printer has before anyone gives it one. */
const DEFAULT_NAMES = [NO_NAME, 'printer', 'm1', 'muon m1', 'muon3d', 'muon3d m1']

interface SavedEntry { apiUrl: string, name?: string, mdnsHost?: string | null, endpointId?: string | null }

/** No printer's id: what an address is held to when only who else it might be matters. */
const NO_PRINTER = '-'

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

/** A printer's own name, to compare with another's: '' for none, the product's, a default, or just its address. */
function realName (entry: SavedEntry | undefined): string {
  if (!entry || addressForms(entry).includes(asWritten(entry.name ?? ''))) return ''
  const shown = stopName(entry.name).trim().toLowerCase()
  return DEFAULT_NAMES.includes(shown) ? '' : shown
}

/** The name as the header says it, from `slug` too. The product's own name is no printer's. */
export function stopName (name: string | null | undefined, slug?: string): string {
  // Saved data may be damaged, and a name is read before the first send: nothing here may throw.
  const shown = shownPrinterName(typeof name === 'string' ? name : '', slug)
  return shown && shown !== Globals.PRODUCT_NAME ? shown : NO_NAME
}

/** The same printer by its id, whatever route it is on now; by its own address when an id is not known. */
function samePrinter (a: StopTarget, b: StopTarget): boolean {
  if (a.id && b.id) return a.id.toLowerCase() === b.id.toLowerCase()
  return !!a.apiUrl && a.apiUrl === b.apiUrl && !isTransportApiUrl(a.apiUrl)
}

const hostOf = (address: string) => address.replace(/^https?:\/\//i, '').replace(/\/+$/, '')

function show (phase: 'sending' | 'stopped' | 'failed', target: StopTarget, other: string | null = null, why: StopFailure | null = null, trying = false, sentTo = '') {
  // The notice must never cost the stop: an error here is reported and the press goes on.
  try {
    stopState.sentTo = sentTo
    stopState.phase = phase
    stopState.printerName = target.name
    stopState.apiUrl = target.apiUrl
    stopState.otherPrinter = other
    stopState.newIdentity = false
    stopState.newName = ''
    stopState.newKnown = false
    stopState.nothingSent = false
    stopState.why = why
    stopState.trying = trying
    stopState.proven = !!target.id && seenThere(target.id, target.apiUrl)
  } catch (error) {
    console.error('Emergency stop: the notice could not be updated', error)
  }
}

/** Sends the stop to `target` now. Resolves once it is confirmed, or once the person has been told it failed. */
export function sendStop (pressed: StopTarget | null): Promise<StopOutcome> {
  // Every press of a stop ends a start still being checked, by whichever way the stop itself goes. It must never cost
  // the stop itself.
  try { notePrintInterrupted() } catch (error) { console.error('Emergency stop: a pending start could not be ended', error) }
  if (!pressed) {
    // A stop still under way keeps the notice: what became of it matters more.
    if (!live.size) {
      shown = null
      stopState.phase = 'none'
    }
    return Promise.resolve('failed')
  }
  const { id, apiUrl } = pressed
  /** The connection that was open as the stop was pressed. */
  const openAtPress = Vue.$socket?.connection?.readyState === PRINTER_SOCKET_OPEN ? Vue.$socket.connection : null
  /**
   * What the page shows live is what its stop stops (KAN-13648): the id that the page's own open connection has named,
   * whether it is known here or not, where that is not `id`. The stop then goes to it at once, over that connection and
   * at that address, and is said of a printer with a new identity.
   */
  const namedOnPage = (): string | undefined => {
    try {
      if (!id || !openAtPress || openAtPress !== Vue.$socket?.connection || isTransportApiUrl(apiUrl)) return undefined
      const here = pressed.store && connectedPrinter(pressed.store)
      if (!here || here.apiUrl !== apiUrl || !(samePrinter(here, pressed) || pressed.openAddress)) return undefined
      const there = socketSaid.get(openAtPress)?.id ?? keptFor(openAtPress)
      return there === id.toLowerCase() ? undefined : there
    } catch {
      return undefined
    }
  }
  // Row 21b (KAN-13648), for every other case: where another printer that is known here named itself last at this one's
  // address, the address is asked first, for a first press and for Try again. In doubt it is not, and the stop goes there
  // at once.
  const anotherLast = () => {
    try { return !!id && !!apiUrl && !isTransportApiUrl(apiUrl) && !!routes?.anotherLastAt?.(id, apiUrl, namedOnPage()) } catch { return false }
  }
  const asksFirst = anotherLast()
  const shownAtPress = namedOnPage()
  /** A connection that names itself only after the press still counts, where nothing has gone out to its printer yet. */
  const isOnPage = (other: string) => other === (asksFirst ? namedOnPage() : shownAtPress)
  // Its own name then: the header's may be what the printer at the address calls itself.
  const again = asksFirst ? { ...pressed, name: pressed.savedName ?? pressed.name } : pressed
  const target = asksFirst ? { ...again, moved: true } : shownAtPress ? { ...pressed, moved: false } : pressed
  return new Promise(resolve => {
    const abort = new AbortController()
    let over = false
    /** The printer it was pressed for has confirmed. */
    let done = false
    let othersOut = false
    /** The printer answered some way, and did not stop. */
    let answered = false
    /** Each try: where it goes (undefined for a way by the printer's own key), and what became of what it sent. */
    const tries: Array<{ address?: string, left?: boolean, refused?: boolean, unanswered?: boolean, came?: boolean }> = []
    /** The connection that last took the stop, when, and whether it has answered. */
    let carrier: unknown = null
    let carriedAt = 0
    let carrierDone = false
    /** The socket that goes over the cloud's shared connection, not to a local address, is what said it stopped. */
    let socketStopped = false
    /** The socket the stop went on is Muon3D's. */
    let carrierManaged = false
    /** An address that took the stop and is not known to be this printer's. */
    let unproven = ''
    /** The addresses that were asked, and nobody could say in time which printer is there. */
    const doubted = new Set<string>()
    /** The sockets that answered before they had said who they are: the address, and the id that would confirm it. */
    const owed = new Map<object, { address: string, meant: string, earlier?: string }>()
    /** Its address refused to say who it is, so nothing was sent there. */
    let shut = false
    /** The ways that are still sending, or will try again. */
    let pending = 0
    /** The address whose socket said it is another printer. */
    let namedOther = ''
    /** The address the notice names: the one whose socket said another printer, or the one not known to be this one. */
    const sentTo = () => hostOf(other ? namedOther : unproven)
    /** The addresses where another printer answered, and who took the stop there. */
    const elsewhere = new Set<string>()
    /** Of those, the ones known only by a saved printer's name, with no id of Control's own: never proof that the stop missed. */
    const guessed = new Set<string>()
    let other: string | null = null
    /** Its id is one nobody here knows. */
    let stranger = false
    /** What that one calls itself, and whether it is a printer known here after all: the one the page shows. */
    let strangerName = ''
    let strangerKnown = false
    /** Nothing but that address is left to try: the words say so at once. */
    let alone = false
    /** An answer came and who gave it is being asked, for at most WHO_LIMIT_MS: nothing more is sent until that is known. */
    const questions = new Set<Promise<unknown>>()
    const holdUntil = Date.now() + HOLD_MS
    const holding = () => questions.size > 0 && !other && Date.now() < holdUntil

    const end = () => {
      if (over) return
      over = true
      live.delete(press)
      clearInterval(look)
      for (const timer of timers) clearTimeout(timer)
      // A stop still queued on a way that went quiet must not land later, after a restart: the reason takes the connection
      // it is queued on down with it, and a socket that has said nothing since it took the stop is let go of.
      // Confirmed over the cloud's socket, the other copy on that connection is only spare: an ordinary reason leaves the
      // connection Control watches the printer on up (KAN-9748).
      const expire = () => abort.abort(socketStopped ? new DOMException('The stop is confirmed.', 'AbortError') : new RequestExpired())
      const letGo = () => {
        if (carrier && !carrierDone && carrier === Vue.$socket?.connection) Vue.$socket.replaceIfSilentSince?.(carriedAt)
      }
      // Another way confirmed: the socket gets a moment to answer before it is taken for dead. Muon3D's copy shares its
      // connection, so it waits for that answer too; nothing more is sent meanwhile.
      if (done && carrierManaged && !carrierDone) {
        setTimeout(() => { expire(); letGo() }, SOCKET_GRACE_MS)
      } else {
        expire()
        if (done) setTimeout(letGo, SOCKET_GRACE_MS)
        else letGo()
      }
    }

    /** The socket was left: it had named another printer. */
    let left = false
    /** The connections this press left: not tried again by it. A new one, and a new press, are judged afresh. */
    const leftBehind = new WeakSet<object>()
    /**
     * The socket has itself named another printer since it opened: any other id, where this press has one; with none,
     * only a different printer that is saved here. One that has not said takes the stop at once, as always.
     */
    const namesAnother = (connection: object, apiUrl: string) => {
      // A damaged saved entry must never cost the stop: in doubt it is not another printer, and the socket gets it.
      try { return namesAnotherNow(connection, apiUrl) } catch { return false }
    }
    const namesAnotherNow = (connection: object, apiUrl: string) => {
      const said = socketSaid.get(connection)
      if (!said) return false
      const meant = (target.id || target.lateId?.())?.toLowerCase()
      // An id nobody here knows may be the printer meant, installed afresh: the stop goes over its socket too, which is at
      // the address it goes to anyway. What it answers never proves the printer meant (`namedBySocket`).
      return meant ? said.id !== meant && !isOnPage(said.id) && knownOther(said.id) : anotherSaved(said.id, apiUrl)
    }
    const knownOther = (id: string) => {
      try { return routes?.knows?.(id) ?? true } catch { return true }
    }
    /** The saved printers, for the names rule: those of the page's store, or what the press was given (a card's). */
    const savedPrinters = (): SavedEntry[] => {
      try {
        const list: unknown = target.saved?.() ?? (target.store?.state.config as { instances?: unknown } | undefined)?.instances
        return Array.isArray(list) ? list.filter(i => !!i && typeof i === 'object') as SavedEntry[] : []
      } catch {
        return []
      }
    }
    /**
     * The names rule, the only one: whether `id` is that of a different printer saved here than the one at `apiUrl`, where
     * this press has no id. Only two real names that differ tell two printers apart: anything less may be one printer at
     * two addresses, and in doubt it sends. A list that cannot be read names no other.
     */
    const anotherSaved = (id: string, apiUrl: string) => {
      try {
        const saved = savedPrinters()
        const mine = realName(saved.find(i => i.apiUrl === apiUrl))
        return !!mine && saved.some(i => typeof i.apiUrl === 'string' && i.apiUrl !== apiUrl && typeof i.endpointId === 'string' &&
          i.endpointId.toLowerCase() === id && !!realName(i) && realName(i) !== mine)
      } catch {
        return false
      }
    }
    /** Whether some saved printer could answer at `apiUrl` and be a different one: then the address is asked. */
    const othersSaved = (apiUrl: string) => savedPrinters().some(i => typeof i.endpointId === 'string' && anotherSaved(i.endpointId.toLowerCase(), apiUrl))
    /** What the socket first said at `apiUrl`, unless that is a different printer saved here: never held as this one. */
    const firstThere = (apiUrl: string) => {
      const id = knownAt(apiUrl)
      try { return id && !anotherSaved(id, apiUrl) ? id : undefined } catch { return undefined }
    }
    /** No stop goes over such a socket, and it is closed. The address and the printer's own ways go by their own rules. */
    const leaveSocket = (connection: object, apiUrl: string) => {
      left = true
      leftBehind.add(connection)
      // Leaving it must never cost the other ways that follow: an error here is reported and the press goes on.
      try {
        noteAnotherThere(apiUrl, socketSaid.get(connection)?.id)
        // What it named is not held as what this address first said.
        if (firstSaid.get(apiUrl)?.id === socketSaid.get(connection)?.id) firstSaid.delete(apiUrl)
        if (connection === Vue.$socket?.connection) Vue.$socket.close?.()
        if (shown === press) {
          stopState.socketOther = true
          const name = stopName(socketSaid.get(connection)?.name)
          if (!stopState.there && name !== NO_NAME) stopState.there = name
        }
      } catch (error) {
        console.error('Emergency stop: the other printer\'s connection could not be left', error)
      }
    }

    const press: Press = {
      // What Try again presses: judged afresh then, by who named itself last.
      target: again,
      stopped: (overMuon3dSocket = false) => {
        socketStopped = socketStopped || overMuon3dSocket
        done = true
        for (const [key, marked] of Object.entries(stopMarks.failed)) {
          if (samePrinter(marked, target)) markStopped(key, marked)
        }
        end()
        if (shown === press) show('stopped', press.target, other, null, false, sentTo())
        resolve('stopped')
      },
      heard: (connection, said) => {
        const answer = owed.get(connection)
        if (!answer) return
        owed.delete(connection)
        if (!said) return
        const another = namesAnother(connection, answer.address)
        if (another) leaveSocket(connection, answer.address)
        if (answer.meant || another) return namedBySocket(said, answer.address, answer.address, answer.meant)
        // With no id: only what was seen earlier differs, so it is not confirmed and nothing more is made of it.
        if (answer.earlier && said.id !== answer.earlier) return judge(answer.address, { who: 'unknown' })
        confirmed()
      }
    }

    /** The printer's own word. It also settles every other press for it, so no straggler is sent after a restart. */
    const confirmed = () => {
      for (const p of [...live]) if (p !== press && samePrinter(p.target, target)) p.stopped(socketStopped)
      press.stopped()
    }

    const asked = new Map<string, ReturnType<StopRoutes['whoIsAt']>>()
    /**
     * Who is at `address`: asked beside each stop that goes there, never before it. Only a question still open or answered
     * just now is shared. One that got no answer says nothing about later, and "this one" stops being true with time.
     */
    const whoIsAt = (address: string) => {
      const sharing = asked.get(address)
      if (sharing) return sharing
      const expected = target.id || target.lateId?.()
      // With no id for this press, what was seen earlier may only refuse the word, never give it, and never holds the stop
      // back: an address is another printer's only where it names a different printer saved here, by the names rule.
      const known = expected ? null : firstThere(address) ?? knownThere(address) ?? (othersSaved(address) ? NO_PRINTER : null)
      const unknown = { who: 'unknown' as const }
      const answer: ReturnType<StopRoutes['whoIsAt']> = !routes || !(expected || known)
        ? Promise.resolve(unknown)
        : expected
          ? routes.whoIsAt(address, expected)
          : routes.whoIsAt(address, known!).then(found => found.who === 'other' && !!found.id && anotherSaved(found.id, address) ? found : unknown)
      asked.set(address, answer)
      answer.then(found => {
        if (found.who === 'other') {
          // With no id of Control's own it is the only way there is: marked only once a stop has gone there. One with an id
          // nobody knows may be the printer meant, installed afresh: it gets the stop until it has taken it (`someoneElse`).
          if (target.id ? !isAfresh(found.id) : tries.some(t => t.left && t.address === address)) {
            elsewhere.add(address)
            if (!target.id) guessed.add(address)
          }
          noteAnotherThere(address, found.id)
          return reword()
        }
        if (found.who === 'this' && expected) noteSeen(expected, address)
        const forget = () => { if (asked.get(address) === answer) asked.delete(address) }
        if (found.who === 'unknown') forget()
        else setTimeout(forget, WHO_STANDS_MS)
      })
      return answer
    }

    type Who = Awaited<ReturnType<StopRoutes['whoIsAt']>>

    /** Whether `id`, at the address of a printer whose id is known, is one nobody here knows, or the one the page shows. */
    const isAfresh = (id?: string) => !!target.id && !!id && (isOnPage(id) || !knownOther(id))

    /** After `show`: the notice's words for a printer that has a new identity. */
    const sayStranger = () => {
      stopState.newIdentity = !!other && stranger && !done
      stopState.newName = stopState.newIdentity ? strangerName : ''
      stopState.newKnown = stopState.newIdentity && strangerKnown
    }

    /** Another printer took the stop at `address`: said at once, and loudly, unless the one meant has confirmed another way. */
    const someoneElse = (address: string, name: string | null, id?: string) => {
      stranger = isAfresh(id)
      strangerName = stranger && name && stopName(name) !== NO_NAME ? stopName(name) : ''
      strangerKnown = stranger && !!id && knownOther(id)
      const meant = target.savedName ?? target.name
      other = name && stopName(name) !== meant ? stopName(name) : 'another printer'
      elsewhere.add(address)
      // Try again is a new press, but what the address itself said still counts: the printer's own ways go at once, and the
      // address must first say it is this printer. With no id there is no other way: it goes to the address once more. So
      // it does where the id there is one nobody knows: that may be this printer, installed afresh.
      if (target.id) press.target = { ...again, name: meant, ...(stranger ? {} : { moved: true }) }
      if (shown === press) {
        show(done ? 'stopped' : 'failed', press.target, other, done ? null : 'elsewhere', !over, sentTo())
        sayStranger()
      }
      otherWays()
    }

    /** The socket that answered has said who it is. */
    const namedBySocket = (said: Said, address: string | undefined, apiUrl: string, meant: string) => {
      if (said.id === meant) return confirmed()
      namedOther = address ?? 'The open connection'
      someoneElse(address ?? apiUrl, said.name, said.id)
    }

    /**
     * Not confirmed: said, unless the open socket may still confirm it in a moment (it has yet to answer, or to say who it
     * is). The notice at FAIL_AFTER_MS does not wait for that.
     */
    const sayUnproven = () => {
      const socketMay = questions.size || (carrier && !carrierDone && carrier === Vue.$socket?.connection)
      if (!doubted.has(unproven) || elsewhere.has(unproven) || done || other || shown !== press || stopState.phase === 'idle') return
      if (socketMay && stopState.phase === 'sending') return
      show('failed', press.target, null, 'unproven', !over, sentTo())
    }

    /** What an answer from an address comes to, once it is known, or not, who gave it. */
    const judge = (address: string, found: Who) => {
      if (found.who === 'other') return someoneElse(address, found.name, found.id)
      if (done) return
      if (found.who === 'this') return confirmed()
      // Not confirmed: the other ways go on, and it is said unless something confirms it in this press.
      doubted.add(address)
      otherWays()
      sayUnproven()
    }

    /** A printer answered that it stopped. Over a way that goes by address, first: which printer? */
    const took = async (address: string | undefined): Promise<void> => {
      if (!address) return confirmed()
      unproven = address
      const question = whoIsAt(address)
      // An address that could not be told once holds the other ways up no more.
      if (!doubted.has(address)) questions.add(question)
      reword()
      const found = await question
      questions.delete(question)
      judge(address, found)
    }

    /**
     * The socket answered before it had said who it is: its word, or the address's, whichever comes first, within one
     * limit. Its own word still counts after that, for as long as the press is under way (`heard`).
     */
    const tookOnSocket = (connection: object, address: string, meant: string, earlier?: string) => {
      unproven = address
      owed.set(connection, { address, meant, earlier })
      const question = new Promise<Who | null>(resolve => {
        const unknown = { who: 'unknown' as const }
        let left = 2
        const silent = () => { if (!--left) resolve(unknown) }
        setTimeout(resolve, WHO_LIMIT_MS, unknown)
        whoIsAt(address).then(found => { if (found.who === 'unknown') silent(); else resolve(found) }, silent)
        const asking: Promise<Said | undefined> = connection === Vue.$socket?.connection ? askWhoTheSocketIs(address) : Promise.resolve(undefined)
        asking.then(said => {
          if (!said) return silent()
          press.heard(connection, said)
          resolve(null)
        })
      })
      questions.add(question)
      reword()
      question.then(found => {
        questions.delete(question)
        if (found) judge(address, found)
        else sayUnproven()
      })
    }

    /** Whether Control's own socket is this printer's. It may have moved to another one while the question was open. */
    const connected = () => {
      const now = target.store && connectedPrinter(target.store)
      if (!now || !(samePrinter(now, target) || (target.openAddress && now.apiUrl === target.apiUrl))) return null
      // An address that must first prove itself is no reason to leave a socket that has said who it is: it goes by its word.
      const silent = target.moved && now.apiUrl === target.apiUrl && !socketSaid.has(Vue.$socket?.connection ?? {})
      return elsewhere.has(now.apiUrl) || silent ? null : now
    }

    /** connected(), where damaged saved data must not stop a send: in doubt not this printer's socket, and the other ways go. */
    const connectedNow = () => {
      try { return connected() } catch (error) {
        console.error('Emergency stop: the open connection could not be checked', error)
        return null
      }
    }

    /** What has left and may have reached this printer: what went to an address another printer holds did not. */
    const sends = () => tries.filter(t => t.left && !(t.address && elsewhere.has(t.address)))
    /** The socket to this printer may yet open again, or has not been tried since it did. */
    const socketMayReturn = () => {
      if (left || !connectedNow()) return false
      const connection = Vue.$socket?.connection
      return connection?.readyState !== PRINTER_SOCKET_OPEN || connection !== carrier
    }
    /** Nothing is left trying: before that no way's failure, and no refusal, is the last word. */
    const allEnded = () => over || (othersOut && !pending && !socketMayReturn())
    /** "Did not take the stop" only when the printer refused it and nothing else that left is still in doubt. */
    const verdict = (): StopFailure => {
      // With no id a name only refuses "Stopped": what went to such an address is not confirmed, never "did not reach".
      if (unproven && (!elsewhere.has(unproven) || guessed.has(unproven))) return 'unproven'
      const out = sends()
      const leftToGuessed = tries.some(t => t.left && !!t.address && guessed.has(t.address))
      // A stop that left to an address only a name claims, and is still in doubt there: never "did not take it" while it is.
      const guessedInDoubt = tries.some(t => t.left && !!t.address && guessed.has(t.address) && (!t.refused || t.unanswered))
      if (answered && !out.some(t => !t.refused || t.unanswered)) return allEnded() && !guessedInDoubt ? 'refused' : 'unconfirmed'
      // Never "did not reach" once an answer has come back from where this printer may be.
      const came = tries.some(t => t.came && !(t.address && elsewhere.has(t.address)))
      if (out.length || came || leftToGuessed) return 'unconfirmed'
      if (asksFirst && (alone || allEnded()) && anotherLast()) return 'taken'
      if (!allEnded()) return 'unconfirmed'
      return shut ? 'unreached' : 'unreachable'
    }
    const nothingLeft = () => !tries.some(t => t.left || t.came)
    /** A send, an answer, or news of who is at an address, can change what the notice says. */
    const reword = () => {
      if (shown !== press || stopState.phase !== 'failed' || stopState.why === 'elsewhere') return
      stopState.why = verdict()
      stopState.sentTo = sentTo()
      stopState.nothingSent = nothingLeft()
    }
    const noteSent = (attempt: typeof tries[number]) => {
      attempt.left = true
      // A way that sends again after a refusal waits for an answer again.
      attempt.refused = false
      reword()
    }
    /** The last words are said as soon as every way has ended, without waiting for the notice's own time. */
    const sayLast = () => {
      if (done || other || shown !== press || stopState.phase === 'idle') return
      const why = verdict()
      if (!allEnded() || why === 'unconfirmed' || why === 'unproven') return reword()
      // Nothing is left to try: the press is over, and these words are said once.
      end()
      show('failed', press.target, null, why, false, sentTo())
      resolve('failed')
    }
    const noteRefused = (attempt: typeof tries[number]) => {
      answered = true
      attempt.refused = true
      sayLast()
    }

    /** A name that came after "Stopped" was said, and is another saved printer's: the notice is put right at once. */
    const namedLate = (connection: object, apiUrl: string) => {
      if (!namesAnother(connection, apiUrl)) return
      // A card that still says "Stopped" of it is put right too.
      for (const [key, marked] of stoppedCards) {
        if (!stopMarks.stopped[key] || !samePrinter(marked, target)) continue
        Vue.delete(stopMarks.stopped, key)
        Vue.set(stopMarks.failed, key, marked)
      }
      if (!shown || !samePrinter(shown.target, target) || stopState.phase !== 'stopped') return
      leaveSocket(connection, apiUrl)
      stopState.socketOther = true
      unproven = apiUrl
      show('failed', shown.target, null, 'unproven', false, sentTo())
    }

    /**
     * With no id, the answer of the connection that was open at the press is the proof, also where it cannot say who it
     * is. A question still open on it gets a moment first: another saved printer's name means not confirmed.
     */
    const provenByAnswer = (connection: object, apiUrl: string, earlier: string | undefined) => {
      const finish = () => {
        if (done || over) return
        if (namesAnother(connection, apiUrl)) {
          leaveSocket(connection, apiUrl)
          unproven = apiUrl
          return judge(apiUrl, { who: 'unknown' })
        }
        const said = socketSaid.get(connection)
        // Only what was seen earlier differs: something changed there, no more is known. Not confirmed.
        if (said && earlier && said.id !== earlier) {
          unproven = apiUrl
          return judge(apiUrl, { who: 'unknown' })
        }
        unnamed.set(connection, () => namedLate(connection, apiUrl))
        confirmed()
      }
      const asking = socketSaid.has(connection) ? undefined : socketAsking.get(connection)
      if (!asking) return finish()
      const waiting = Promise.race([asking, new Promise(resolve => setTimeout(resolve, WHO_LIMIT_MS))])
      questions.add(waiting)
      waiting.then(() => {
        questions.delete(waiting)
        finish()
      })
    }

    const overSocket = (apiUrl: string) => {
      const connection = Vue.$socket?.connection ?? null
      const isOpen = connection?.readyState === PRINTER_SOCKET_OPEN
      if (connection && namesAnother(connection, apiUrl)) {
        leaveSocket(connection, apiUrl)
        // Not left to the timer: with the socket gone these are the ways there are. It runs once.
        return otherWays()
      }
      if (isOpen) {
        carrier = connection
        carriedAt = Date.now()
        carrierDone = false
        carrierManaged = isTransportApiUrl(apiUrl)
      }
      const address = isTransportApiUrl(apiUrl) ? undefined : apiUrl
      const attempt: typeof tries[number] = { address }
      if (isOpen) {
        tries.push(attempt)
        noteSent(attempt)
      }
      Promise.resolve(SocketActions.printerEmergencyStop()).then(answer => {
        if (carrier === connection) carrierDone = true
        if (answer === undefined) {
          otherWays()
          return sayUnproven()
        }
        // What the socket that answered has said it is, since it opened.
        const said = connection ? socketSaid.get(connection) : undefined
        Object.assign(attempt, { came: true })
        const own = (target.id || target.lateId?.())?.toLowerCase()
        // With no id, what the address said earlier may only refuse the word: it never confirms, and never holds a stop.
        const meant = own ?? firstThere(apiUrl)
        // Asked again here: it may have named another printer between the send and this answer. Nothing is confirmed by
        // such a socket. It is left, and the other ways go on.
        if (connection && namesAnother(connection, apiUrl)) {
          leaveSocket(connection, apiUrl)
          // With no id it is another saved printer that it named (`namesAnother`): the notice says a different printer is
          // there (`leaveSocket`), whatever was seen earlier, and the address is judged by its own answer.
          if (said && own && said.id !== own) return namedBySocket(said, address, apiUrl, own)
          unproven = address ?? apiUrl
          return judge(unproven, { who: 'unknown' })
        }
        if (said && meant && said.id !== meant) {
          if (own) return namedBySocket(said, address, apiUrl, own)
          unproven = address ?? apiUrl
          return judge(unproven, { who: 'unknown' })
        }
        // A managed connection reaches the printer by its own key.
        if (!address || said) {
          socketStopped = !address
          return confirmed()
        }
        // With no id, the connection open at the press proves by its answer; one made since may be another printer's.
        if (!own && !!connection && connection === openAtPress) return provenByAnswer(connection, apiUrl, meant)
        tookOnSocket(connection ?? {}, address, own ?? '', own ? undefined : meant)
      }, error => {
        // A refusal is an answer; anything else leaves this send in doubt.
        if (requestRefused(error)) Object.assign(attempt, { refused: true })
        reword()
        otherWays()
      })
      if (address) whoIsAt(address)
    }

    const go = async (way: StopWay) => {
      let wait = RETRY_MS
      // A way's first send is never held, nor taken away by what was heard since the press.
      let first = true
      /** This way will not try again. */
      const ended = () => {
        pending--
        sayLast()
      }
      while (!abort.signal.aborted && (first || !(way.address && elsewhere.has(way.address)))) {
        // Over, though not yet expired (the socket is having its moment): nothing more is sent. A way's first send is not
        // taken away by that.
        if (over && !first) return
        first = false
        const attempt: typeof tries[number] = { address: way.address }
        tries.push(attempt)
        const report: StopReport = {
          sent: () => noteSent(attempt),
          needless: () => done,
          shut: () => { shut = true },
          refused: () => noteRefused(attempt),
          unanswered: () => { attempt.unanswered = true; reword() },
          unsure: at => {
            unproven = at
            judge(at, { who: 'unknown' })
          }
        }
        // Each way by itself: whatever one throws, it costs no other its stop.
        let sending: Promise<StopAnswer>
        try {
          sending = way.send(abort.signal, report).catch((): StopAnswer => 'lost')
          if (way.address) whoIsAt(way.address)
        } catch (error) {
          console.error('Emergency stop: a way could not send', error)
          sending = Promise.resolve('lost')
        }
        const answer = await sending
        if (answer !== 'lost') attempt.came = true
        if (answer === 'stopped') {
          await took(way.address)
          // Not known who took it: asked, and sent, again, so that proof can still come in this press.
          if (done || over || !way.address || elsewhere.has(way.address)) return ended()
        }
        // Its answer to this caller: asking the same way again does not change it.
        if (answer === 'refused') {
          // Another printer at that address refusing says nothing about this one.
          if (!way.address || (await whoIsAt(way.address)).who !== 'other') noteRefused(attempt)
          return ended()
        }
        // It answered, so nobody may say that nothing got there.
        if (answer === 'error' && !attempt.left) noteSent(attempt)
        await new Promise(resolve => setTimeout(resolve, wait))
        while (holding() && live.has(press)) await Promise.race([...questions, new Promise(resolve => setTimeout(resolve, holdUntil - Date.now()))])
        wait = Math.min(MAX_RETRY_MS, wait * 2)
      }
      // Another printer has its address now: nothing more goes this way.
      ended()
    }

    const otherWays = () => {
      if (othersOut || over) return
      othersOut = true
      // A reconnect waiting out its backoff goes now.
      try {
        if (!left && connectedNow()) Vue.$socket?.retryNow?.()
      } catch (error) {
        console.error('Emergency stop: the connection could not be retried', error)
      }
      let ways: StopWay[] = []
      try { ways = routes?.ways(target) ?? [] } catch (error) { console.error('Emergency stop: the ways could not be read', error) }
      pending = ways.length
      alone = !!ways.length && ways.every(way => way.maybe) && (left || !connectedNow())
      for (const way of ways) go(way)
      sayLast()
    }

    let idKnown = !!target.id
    /**
     * The id was learned while the press lasts: the ways it opens go out then, beside the address, which has the stop
     * already. Each goes by that printer's own key, or asks first.
     */
    const onceLearned = () => {
      if (idKnown || !othersOut || over) return
      try {
        const id = target.lateId?.()
        if (!id) return
        idKnown = true
        const more = (routes?.ways({ ...target, id }) ?? []).filter(way => way.address !== target.apiUrl)
        pending += more.length
        for (const way of more) go(way)
      } catch (error) {
        console.error('Emergency stop: the ways of an id learned late could not be read', error)
      }
    }

    const fail = (trying: boolean) => {
      // Read and put away already: giving up on it is no news.
      if (shown !== press || stopState.phase === 'idle' || (!trying && stopState.phase !== 'failed')) return
      show('failed', press.target, other, other ? 'elsewhere' : verdict(), trying, sentTo())
      stopState.nothingSent = nothingLeft()
      sayStranger()
    }

    live.add(press)
    shown = press
    // Nothing here may stop the sends below.
    try {
      stopState.socketOther = false
      stopState.there = asksFirst ? routes?.nameLastAt?.(apiUrl) ?? '' : ''
      stopState.offline = !connectedNow() || Vue.$socket?.connection?.readyState !== PRINTER_SOCKET_OPEN
    } catch (error) {
      console.error('Emergency stop: the notice could not be updated', error)
    }
    show('sending', again, null, null, true)

    // The socket came back while the press was waiting: it goes there too, once a connection.
    const look = setInterval(() => {
      onceLearned()
      const connection = Vue.$socket?.connection
      if (holding() || !connection || connection === carrier || leftBehind.has(connection) || connection.readyState !== PRINTER_SOCKET_OPEN) return
      const now = connectedNow()
      if (now) overSocket(now.apiUrl)
    }, SOCKET_LOOK_MS)
    const timers = [
      // Not waited for: the socket gets no time to itself (KAN-9748).
      setTimeout(otherWays, 0),
      setTimeout(() => { fail(true); resolve('failed') }, FAIL_AFTER_MS),
      setTimeout(() => { end(); fail(false) }, asksFirst ? ASKS_FOR_MS : CANCEL_AFTER_MS)
    ]

    // The first stop goes over the socket and to the address, in this one step: an answer that comes at once must not end
    // the press before the other ways have sent. (The timer above then finds them out already.)
    const now = connectedNow()
    if (now) {
      try { overSocket(now.apiUrl) } catch (error) { console.error('Emergency stop: the open connection could not send', error) }
    }
    otherWays()
    if (alone && asksFirst && shown === press) show('failed', press.target, null, verdict(), true)
  })
}

/** The notice's Try again: a new press for the same printer. It does not wait for the last one, and does not ask again. */
export function tryStopAgain (target = stopShown()): Promise<StopOutcome> | null {
  return target ? sendStop(target) : null
}

/** The printer of the press the notice shows. */
export function stopShown (): StopTarget | undefined {
  return shown?.target
}

/** A press that could not be sent at all, of `printer` where that is known. It takes the notice from whatever it showed; a later send takes it back. */
export function stopNotSent (printer = '') {
  // A press on the stop ends a start still being checked, even when the stop itself could not go: first, and on its own.
  try {
    notePrintInterrupted()
  } catch (error) {
    console.error('Emergency stop: a start being checked could not be ended', error)
  }
  shown = null
  stopState.printerName = printer || NO_NAME
  stopState.trying = false
  // What was found out about another press's printer is not said of this one.
  stopState.socketOther = false
  stopState.there = ''
  stopState.newIdentity = false
  stopState.why = 'unsent'
  stopState.phase = 'failed'
}

/** Puts the notice away. It does not touch what is still under way, which speaks up again if the printer confirms it. */
export function dismissStop () {
  stopState.phase = 'idle'
}

interface StopPage {
  $store: StoreLike;
}

/**
 * A press of any stop button or Ctrl+Shift+E: sent at once. No question, and no setting that could bring one back
 * (Jack, 21 December): a value saved by an older Control is not read.
 */
export function emergencyStop (page: StopPage, target: StopTarget | null = openPrinter(page.$store)): Promise<StopOutcome> {
  return sendStop(target)
}
