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
import { forgetAddresses, hearNames, keptFor, knownThere, networkNow, noteAnotherThere, noteNamed, noteSeen, seenThere } from './connection-proof'
import { NO_NAME, namesDiffer, realName, sameName, stopName, type SavedEntry } from './real-name'
import { forgetRestarts, noteRestarted, restartedSince } from './restarts'
import { notePrintInterrupted, noteStopPressed } from '@/services/print-start/interrupt'
import { SocketActions } from '@/api/socketActions'
import { requestRefused } from '@/services/managed-transport/refusal'
import { PRINTER_SOCKET_OPEN, RequestExpired } from '@/services/managed-transport/types'
import { idText } from '@/services/muon-cloud/ids'
import { isTransportApiUrl } from '@/services/muon-cloud/origin'
import { isPrinterSecureOrigin } from '@/services/secure-origin'
import { currentPrinterGeneration } from '@/services/printer-pages/generation'
import { running, setStopAnswerSource } from './stop-running'

export { NO_NAME, namesDiffer, stopName } from './real-name'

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
/** A send with no answer for this long holds back none after it: the next try goes beside it, at its usual time. */
export const ANSWER_WITHIN_MS = 2000
/** At most so many sends of one way wait for their answer at once: the next try takes the place of the oldest, which is ended. */
const AT_ONCE_PER_WAY = 3
/** The answer of a send, or null where none came within ANSWER_WITHIN_MS. */
const within = (sending: Promise<StopAnswer>) => new Promise<StopAnswer | null>(resolve => {
  const timer = setTimeout(() => resolve(null), ANSWER_WITHIN_MS)
  sending.then(answer => { clearTimeout(timer); resolve(answer) }, () => { clearTimeout(timer); resolve('lost') })
})
/** How often a press looks for a socket that came back. */
const SOCKET_LOOK_MS = 100
/** How long an answer to "who is at this address" stands. The network can drop and return with another printer there. */
const WHO_STANDS_MS = 1000
/** How long the address has to say once more who it is, after "Stopped" on its word (KAN-14331). */
export const ONCE_MORE_MS = 1000
/** How long, in all, a stop's answer over the socket holds the other ways up until it is known who gave it. */
const WHO_LIMIT_MS = 1500
/** How long after the press in which the address named it another entry's key is still used by a new press, while it is unanswered. */
export const NAMED_KEPT_MS = 2 * 60_000
/** How long after the press the questions of who answered may hold anything back, all of them together. */
export const HOLD_MS = 1500

/**
 * What one try came to. `stopped` only on the printer's own word. `refused`: it answered, and will not do it for this
 * caller. `error`: it answered, but could not do it now. `lost`: no answer.
 */
export type StopAnswer = 'stopped' | 'refused' | 'error' | 'lost'

/** Who a printer said it is, on the very connection the stop goes on. */
export interface StopSaid { id: string, name: string | null }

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
  /** There is no such way to the printer now: nothing was tried. */
  absent?: () => void;
  /** This way cannot reach the printer at all, and no printer said so: it is not tried again (KAN-14048). */
  over?: () => void;
  /**
   * Who answers on the connection this way is about to send on, for a way to an address. True where that is another printer:
   * then nothing goes to it. What this way's stop is answered counts as that one's word, and nobody else is asked (KAN-14154).
   */
  heard?: (said: StopSaid) => boolean;
  /** Who said it is at `address`, however this way asked: an answer from there counts only while nobody else has said so too. */
  named?: (address: string, id: string | null, name?: string | null) => void;
  /** Whether two printers have named themselves at `address` in this press: no answer from there is any one's word. */
  doubted?: (address: string) => boolean;
  /** The address whose answer this way gives, for one that asked there itself: said last, right before the answer. */
  from?: (address: string) => void;
  /** Another printer took the stop at `address`, by its own word there: for a way that asked there itself. It has done its part. */
  another?: (address: string, said: StopSaid) => void;
  /** Whether the address is another printer's by now, or is done with: a connection that did not say who is there sends nothing. */
  gone?: () => boolean;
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
  /** It goes by the target's `alsoBy`: not where another printer was known to have the address before it was tried, and its answer alone confirms nothing. */
  also?: boolean;
  /** It may come to nothing: no connection held yet, an address not listed yet, or one another printer named last. */
  maybe?: boolean;
  /** A connection of the stop's own (stop-socket.ts): it asks who is there itself, and nothing else is asked before it goes. */
  line?: boolean;
  /** Over a connection that is open already: a send with no answer holds back none after it, as at an address. */
  open?: boolean;
  /** To a saved or listed address that it asks itself before it sends: a send with no answer holds back none after it either. */
  asksItself?: boolean;
}

interface StoreLike {
  state: { config?: { apiUrl?: string }, socket?: { stalled?: boolean } };
  getters?: Record<string, any>;
}

/** One try: where it goes (undefined for a way by the printer's own key), and what became of what it sent. */
interface StopAttempt {
  address?: string;
  left?: boolean;
  stopped?: boolean;
  refused?: boolean;
  unanswered?: boolean;
  /** An answer came back, whatever it said. */
  came?: boolean;
  absent?: boolean;
  /** Its way said it is not to be tried again. */
  last?: boolean;
  /** Who said it is there, on the connection this one went on. */
  said?: StopSaid;
  /** Where its answer is from, for a way that asked there itself before it sent. */
  at?: string;
  /** When it was sent. */
  sentAt?: number;
  /** Who is there, by what was asked with this send, where that was said. */
  told?: Awaited<ReturnType<StopRoutes['whoIsAt']>>;
  /** Its answer came after the next try had gone. */
  late?: boolean;
  /** Its way has been refused, with this try or a later one: it is no longer open. */
  closed?: boolean;
  /** For words only, as `met`: this try went over a connection that was open. */
  open?: boolean;
  /** Somebody at its address named itself to this try, or answered it without confirming anything. */
  met?: boolean;
}

/** The key of a printer once met at a target's address (`alsoBy`), and what became of the stops that went by it. */
interface KeptKey {
  id: string;
  guess: boolean;
  /**
   * For a guess: the address named exactly this printer, so it is the one that was meant. When the press began in which it last
   * did, and on which network. A guess without it is used only while the address names nobody, and is never remembered.
   */
  named?: { at: number, network: number };
  /** See `StopTarget.alsoOwn`. */
  own: boolean;
  /** Every try by it, over all presses until it is settled. */
  sends: StopAttempt[];
  /** The address has named another printer. It may be the one that was meant, or be there because that one moved. */
  otherThere: boolean;
  /** Since when it is waited for: the order of what happened here (`events`), and the time. */
  turn: number;
  at: number;
  /**
   * For a guess: the presses in which its printer has most likely been stopped, though that is not confirmed (`signs`). It is
   * not taken along to a new press then: it would only reach what that printer does by then.
   */
  got: Set<object>;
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
  /**
   * `id` is only what the address said before the press: the stop goes by it as by any other, and it confirms nothing, as one that
   * is learned during the press (KAN-14344). Whoever has the address now said it, and that may not be the one that is meant.
   */
  heard?: true;
  /** `apiUrl` is the address the page is on, so its open socket is this printer's whatever id is held for it. */
  openAddress?: boolean;
  /** A card's printer at a plain address: it must say it is this one before anything is sent there (KAN-9809). */
  moved?: boolean;
  /**
   * Its saved entry as it last was, where that is gone or `apiUrl` was never saved (KAN-13412): with an id or without, nothing
   * goes to `apiUrl` before the printer there has said it is this one, or while it is silent if it was the last to say so.
   */
  lost?: object;
  /** Another printer that goes by the same page address is on this network: said where the stop fails (KAN-13412). */
  otherHere?: true;
  /**
   * The printers the person said this one is not, when it has no id of its own (KAN-13412). One of them may have its address
   * now. It is never sent this stop, and its answer never counts. Nothing Control works out by itself belongs here: this is
   * the only thing that holds a stop back from its address.
   */
  notSame?: string[];
  /**
   * With no id: the key of the printer last met at `apiUrl` (KAN-13412). The stop goes to that one as well as to the address, and
   * as fast: after a move it is the only way that gets there. Not where another printer is already known to have the address.
   * Once it has been tried it is tried until it answers, whoever is at the address. It may be a different printer, so its
   * answer never says this one has stopped, nor does the address by naming that printer: it is only remembered.
   */
  alsoBy?: string;
  /**
   * It is not this entry's own: another entry's at the same address, or one of a printer elsewhere that only looks like this one.
   * It gets the stop only once the address has named exactly that printer, in this press; or where the address names nobody, and
   * that printer was the last to name or prove itself there since this page last changed network. Asked before every send.
   */
  alsoGuess?: true;
  /**
   * It was saved for this entry by the entry's own network name. With the address naming exactly that printer in this press
   * those are two signs of one printer: then the address's answer counts as with a known id. The key alone never does.
   */
  alsoOwn?: true;
  /** `id` is only what the printer at `apiUrl` said, and the entry saved there has no key: it may have been another one's. */
  learned?: true;
  /** With no key of its own: the saved entry it was pressed for, or its mark (`StopRoutes.markOf`) once it has one. */
  entry?: object | string;
  /** On Try again, for one that is not saved: the kept keys of the press before. */
  tried?: KeptKey[];
  /** The saved printers, where there is no `store` to read them from (a card's press). */
  saved?: () => unknown;
  /** Ways beside those of `StopRoutes.ways`: connections the caller holds open to this printer (the first set-up's). */
  extra?: () => StopWay[];
}

export interface StopRoutes {
  /** The printer Control's connection is to: its id, null when Control does not know it or has none, its `alsoBy`, and its saved name. */
  connected: () => { id: string | null, savedName?: string, slug?: string, alsoBy?: string, alsoGuess?: true, alsoOwn?: true, learned?: true, entry?: object };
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
  /**
   * Whether the last printer that named itself at `apiUrl` is another one than `id` and `onPage`, and known here. Only for a
   * printer whose id is known, whose address is then asked first; `anotherAt` is about a kept key and holds back no address.
   */
  anotherLastAt?: (id: string, apiUrl: string, onPage?: string) => boolean;
  /** What that printer is called here, '' for nothing. */
  nameLastAt?: (apiUrl: string) => string;
  /**
   * Asks who is at `apiUrl`. Bounded, and never rejects. `other` only when that printer itself says it is not `id`, nor one of
   * several. `name` with `unknown`: what it calls itself where it gave no id.
   */
  whoIsAt: (apiUrl: string, id: string | string[]) => Promise<{ who: 'this' | 'unknown', name?: string } | { who: 'other', name: string | null, id?: string }>;
  /** Whether this page's lists or open connection already put another printer than `id`, a kept key's, at `apiUrl`. Asks nobody. */
  anotherAt?: (apiUrl: string, id: string) => boolean;
  /**
   * What tells a saved entry without a key from every other, whatever its address and name. Null when it has none yet, or is
   * gone, has a key by now or was given another address. `make` gives it one.
   */
  markOf?: (entry: object | string, make: boolean) => string | null;
  /** Whether the person said the entry with this mark is not the printer with this id. */
  saidNot?: (mark: string, id: string) => boolean;
  /** The person says the entry with this mark is not the printer with this id: kept with the entry. */
  sayNot?: (mark: string, id: string) => void;
  /** Every saved printer, whatever a press was given: for the names of the others, and for its own real one. */
  saved?: () => SavedEntry[];
  /** Whether two entries without an id, each itself or its mark, are one and the same: the list may have been read anew. */
  sameEntry?: (a: object | string, b: object | string) => boolean;
  /** What this page calls the printer with this id, null when it knows no name for it. Asks nobody. */
  nameOf?: (id: string) => string | null;
  /** The names the printer with this id last gave itself, as the lists here have them; never one the person gave it. */
  namesGiven?: (id: string) => string[];
  /** Whether it is a fact that nothing from this page can reach the printer (KAN-14730). For words only. */
  noWay?: (target: StopTarget, early?: boolean) => boolean;
  listPending?: () => boolean;
  /** Another printer is at the target's address: its `alsoBy` is no longer kept with the entry. */
  forgetAlso?: (target: StopTarget) => void;
}

let routes: StopRoutes | null = null

/** Counts the presses' keys and the stops, so that a stop is known to have come after a key was taken along. */
let events = 0
/** The printers that have stopped, each confirmed by its own id, by whichever press and whichever way: when they last did. */
const stoppedAt = new Map<string, number>()

/**
 * The keys of printers that have not been stopped yet as far as this page knows, by the mark of the entry that was pressed
 * (KAN-13412). A new press for that entry goes by them again, as Try again does, though it no longer keeps them. Never one
 * for another entry, though it has the same address: nobody pressed for that printer there. Only for as long as this page is
 * open: never saved. A guess is kept only once the address has named it, and not for long (`stillKept`). One goes from every
 * entry as soon as its printer has stopped, by whatever way, or has been restarted since: a stop then would only reach what
 * it prints next.
 */
const unanswered = new Map<string, KeptKey[]>()

/** App.vue hands in the other ways (stop-ways.ts). Not imported here: this file is under every component's mixin. */
export function useStopRoutes (other: StopRoutes | null) {
  routes = other
  forgetAddresses()
  forgetRestarts()
  unanswered.clear()
  stoppedAt.clear()
}

/**
 * `refused` is only a printer's own proven refusal. `unreached`: nothing was sent, and no way is left to try. `taken`: nothing
 * was sent, as another printer that is known here named itself last at its address, whose id is known (KAN-13648). `denied`: a
 * printer the person said this one is not has its address, and nothing was sent there. `unsettled`: only the printer met at
 * its address before has stopped (KAN-13412). `withheld`: nothing was sent, and the only address it was known at does not say
 * it is this one (`StopTarget.lost`). `unsent`: the press itself could not send (stopNotSent).
 */
export type StopFailure = 'unreachable' | 'unreached' | 'taken' | 'unconfirmed' | 'refused' | 'elsewhere' | 'unproven' | 'denied' | 'unsettled' | 'withheld' | 'unsent'

/** What StopNotice shows. */
export const stopState = Vue.observable({
  phase: 'idle' as 'idle' | 'sending' | 'stopped' | 'failed' | 'none',
  printerName: '',
  /** Failed, and what was already under way may still get there, until CANCEL_AFTER_MS. */
  trying: false,
  why: null as StopFailure | null,
  /** As it was pressed, nothing from this page could reach the printer: said at once (KAN-14730). Words only. */
  noWay: false,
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
  /** It answers at this one's address by this one's own real name: most likely the one meant, set up afresh (KAN-14344). */
  setUpAfresh: false,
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
  there: '',
  /**
   * The printer `alsoBy` names got this stop too, and the address then turned out to be another printer's, the one that was
   * meant (KAN-13412): its name, '' when nothing here knows it. Null while the address has named nobody.
   */
  alsoSent: null as string | null,
  /**
   * Stopped, by the word of the open connection, and a printer tried by a kept key has not answered (KAN-13412): that one is
   * never called stopped.
   */
  silentOther: false,
  /** The person can say here that the silent one is not this printer (`stopNotMine`). */
  mayDeny: false,
  /** Not confirmed, for a printer saved without an id: what the one that answered calls itself, '' for nothing. */
  answersAs: '',
  /** Another printer answered at the address as well, and it is one nobody here knows. */
  stranger: false,
  /**
   * Another printer saved here has answered at this one's own address, nothing has confirmed this one, and the address is still
   * asked: said at once. Until this one names itself there again.
   */
  savedThere: false,
  /**
   * Not confirmed: a printer whose id was only learned during the press has stopped, by its own key. What it is called here,
   * '' where it has no name of its own. Null for none.
   */
  learnedStopped: null as string | null
})

type Said = { id: string, name: string }
/** Who each open socket said it is, asked over that socket. A new or re-opened connection starts with nothing. */
const socketSaid = new WeakMap<object, Said>()
/** What one called itself that gave no id: who it is not, and never who it is. */
const socketCalled = new WeakMap<object, string>()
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

/** The same, while the connection that named it is still open: who is there now. */
function nowAt (apiUrl: string): string | undefined {
  const known = knownAt(apiUrl)
  const connection = Vue.$socket?.connection
  return known && connection && socketSaid.get(connection)?.id === known ? known : undefined
}

/** The socket opened or closed: what it said before no longer counts. */
export function forgetSocket () {
  const connection = Vue.$socket?.connection
  if (!connection) return
  socketSaid.delete(connection)
  socketCalled.delete(connection)
  socketAsking.delete(connection)
  unnamed.delete(connection)
  shutDown.delete(connection)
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
    if (socketAsking.get(connection) !== asking) return undefined
    const name = [identity?.display, identity?.name].find((n): n is string => typeof n === 'string' && n.trim() !== '')
    if (!id) {
      if (name) socketCalled.set(connection, name.trim())
      if (name && apiUrl && !isTransportApiUrl(apiUrl)) noteNamed(apiUrl, null, name.trim())
      return undefined
    }
    const said = { id, name: name?.trim() ?? '' }
    socketSaid.set(connection, said)
    // It has named itself at that address.
    if (apiUrl && !isTransportApiUrl(apiUrl)) {
      noteSeen(id, apiUrl)
      noteNamed(apiUrl, id, said.name)
    }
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

// Its notice ("Stopped" goes by itself after seconds, a failure when it is closed), or a card that says it is not confirmed.
setStopAnswerSource(() => stopState.phase !== 'idle' || Object.keys(stopMarks.failed).length > 0)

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
  stopped: (overMuon3dSocket?: boolean, by?: string | null) => void;
  /**
   * Another press for this address was confirmed, by the printer `by` when it said who it is. That ends what goes to the
   * address. A way by a printer's own key is not that press's to end: it goes on until it is answered itself. `at`: the
   * address whose word that was, where it was one's.
   */
  addressStopped: (by: string | null | undefined, overMuon3dSocket: boolean, at?: string) => void;
  /** The printer `id` has stopped: nothing more goes by its key. `mine`: this press learned it, and draws its own end from it. */
  keyDone: (id: string, reason: unknown, mine: boolean) => void;
  /** The person said the printers that have not answered are not this one: nothing more goes to them. */
  deny: () => void;
  /** A socket said who it is, or (null) was opened again: what became of the stop it had answered before. */
  heard: (connection: object, said: Said | null) => void;
}

const live = running as Set<Press>
export { stopRunning } from './stop-running'
/** The press the notice is about: the last one. */
let shown: Press | null = null

/** The printer Control's own connection is to, whatever page is showing. */
function connectedPrinter (store: StoreLike): StopTarget | null {
  const apiUrl = store.state.config?.apiUrl ?? ''
  const { id, savedName, slug, alsoBy, alsoGuess, alsoOwn, learned, entry } = routes?.connected() ?? { id: null, savedName: undefined, slug: undefined, alsoBy: undefined, alsoGuess: undefined, alsoOwn: undefined, learned: undefined, entry: undefined }
  // Muon3D's placeholder address names no printer: with no id there is none.
  if (!apiUrl || (isTransportApiUrl(apiUrl) && !id)) return null
  const saved = savedName ? stopName(savedName) : NO_NAME
  const shownName = stopName(store.getters?.['config/getDisplayName'] as string | undefined, slug)
  // The header's name, else the one it is saved under, as its card shows it.
  const name = shownName !== NO_NAME ? shownName : saved
  const kept = { ...(!id && alsoBy ? { alsoBy, alsoGuess, alsoOwn } : {}), ...(id && learned ? { learned } : {}), ...(entry && (!id || learned) ? { entry } : {}) }
  return { id, apiUrl, name, ...(saved !== NO_NAME ? { savedName: saved } : {}), ...kept, store }
}

/** The printer a stop pressed now is for: the one whose page it is, else the one Control is connected to. Null for none. */
export function openPrinter (store: StoreLike): StopTarget | null {
  const page = routes?.pagePrinter()
  return page === undefined ? connectedPrinter(store) : page
}

/** No printer's id: what an address is held to when only who else it might be matters. */
const NO_PRINTER = '-'

/** The printers the person said a target without an id is not. */
const deniedBy = (t: StopTarget): string[] => t.id || !Array.isArray(t.notSame) ? [] : t.notSame.filter(id => typeof id === 'string').map(id => id.toLowerCase())

/** The same printer by its id, whatever route it is on now; by its own address when an id is not known. */
function samePrinter (a: StopTarget, b: StopTarget): boolean {
  if (a.id && b.id) return idText(a.id) === idText(b.id)
  if (deniedBy(a).includes(idText(b.id)) || deniedBy(b).includes(idText(a.id))) return false
  return !!a.apiUrl && a.apiUrl === b.apiUrl && !isTransportApiUrl(a.apiUrl)
}

/** Whether `address` is a printer's secure name: its certificate says which printer answers there. */
const provenByName = (address: string) => {
  try { return isPrinterSecureOrigin(new URL(address)) } catch { return false }
}

const hostOf = (address: string) => address.replace(/^https?:\/\//i, '').replace(/\/+$/, '')

const sameId = (a: string | null | undefined, b: string | null | undefined) => !!a && idText(a) === idText(b)

const stoppedBy = (k: KeptKey) => k.sends.some(t => t.stopped)
/** Its printer has stopped since it was taken along, by this key or by any other way of any press. */
const hasStopped = (k: KeptKey) => stoppedBy(k) || (stoppedAt.get(idText(k.id)) ?? 0) > k.turn
/** Nothing more goes by it. A restart ends only a guess here: the entry's own key goes on in a press that is under way. */
const finished = (k: KeptKey) => hasStopped(k) || (k.guess && restartedSince(k.id, k.at))
/** It stopped, or it refused every way there was. One refusal settles nothing while another way is open. */
const settled = (k: KeptKey) => hasStopped(k) || (k.sends.some(t => t.refused) && k.sends.every(t => t.closed || t.absent))
/** Another printer was known at the address before anything went by this key: nothing does. */
const heldBack = (k: KeptKey) => k.otherThere && !k.sends.length && !k.named
const readNo = (t: StopTarget, k: KeptKey, mark: string | null): boolean => deniedBy(t).includes(idText(k.id)) || !!(mark && routes?.saidNot?.(mark, k.id))
const saidNo = (t: StopTarget, k: KeptKey, mark: string | null): boolean => {
  // Damaged saved data must not hold a stop back: in doubt nobody said no.
  try { return readNo(t, k, mark) } catch { return false }
}
/** A guess the address has never named: see `KeptKey.named`. */
const unnamedGuess = (k: KeptKey) => k.guess && !k.named
/** Whether a new press still goes by it: a guess only for a while after the address named it, and on the same network. */
const stillKept = (k: KeptKey) => !k.guess || (!!k.named && Date.now() - k.named.at <= NAMED_KEPT_MS && k.named.network === networkNow())

/** Looked at before every send: one whose time is over, or that was named on another network, is only a guess again. */
const review = (k: KeptKey) => { if (k.named && !stillKept(k)) k.named = undefined }

/**
 * `id` has stopped, by its own word: no entry keeps its key any longer, and what still goes by it ends. `turn`: when it answered,
 * if it said who it is only later. Never costs a stop its word.
 */
function printerStopped (id: string, reason: unknown, from: Press, turn = ++events) {
  stoppedAt.set(idText(id), Math.max(turn, stoppedAt.get(idText(id)) ?? 0))
  for (const [mark, keys] of unanswered) unanswered.set(mark, keys.filter(k => !hasStopped(k)))
  for (const press of [...live]) {
    try { press.keyDone(id, reason, press === from) } catch (error) { console.error('Emergency stop: a kept key could not be ended', error) }
  }
}

/** The connections on which Klipper was heard to shut down, since they opened. */
const shutDown = new WeakSet<object>()

/** How many times this page has heard that Klipper stopped. What waits to send takes it at its start and ends when it has moved. */
let shutdowns = 0
export const klipperShutdowns = () => shutdowns

/** A fresh state says 'shutdown': the notice can be missed with a lost connection. Counted only, so no restart is read from it. */
export function noteKlipperStopped () {
  shutdowns++
}

export function noteKlipperShutdown () {
  noteKlipperStopped()
  const connection = Vue.$socket?.connection
  if (connection) shutDown.add(connection)
}

/**
 * Klipper is ready on the printer the open connection is to: a restart only if the same connection told of a shutdown before,
 * because Moonraker sends "ready" (and "disconnected" before it) also when only its own link to Klipper was lost for a moment,
 * in the middle of a print, while Klipper leaves a shutdown only by a restart. In doubt no restart is noted. Asks nobody.
 */
export function noteKlipperReady () {
  const connection = Vue.$socket?.connection
  if (connection && shutDown.delete(connection)) noteRestarted(socketSaid.get(connection)?.id)
}

/** The mark of the entry `t` was pressed for. Whatever goes wrong here must not cost the stop. */
function markOf (t: StopTarget, make: boolean): string | null {
  if (!t.entry || (t.id && !t.learned)) return null
  try { return routes?.markOf?.(t.entry, make) ?? null } catch { return null }
}

/**
 * Every key a stop for `t` goes by besides its own: `alsoBy`, and those that never answered an earlier one for the same entry.
 * `likely`: with those whose printer has most likely been stopped, for the words only.
 */
function keptKeys (t: StopTarget, mark: string | null, likely = false): KeptKey[] {
  const open = ((mark ? unanswered.get(mark) : t.tried) ?? []).filter(k => stillKept(k) && (likely || !k.guess || !k.got.size) && !settled(k) && !restartedSince(k.id, k.at) && !saidNo(t, k, mark))
  if (!t.id && t.alsoBy && typeof t.alsoBy === 'string') {
    const known = open.find(k => sameId(k.id, t.alsoBy))
    if (known) {
      known.own = !!t.alsoOwn
      known.guess = known.guess && !!t.alsoGuess
    } else open.unshift({ id: t.alsoBy, guess: !!t.alsoGuess, own: !!t.alsoOwn, sends: [], otherThere: false, turn: events, at: Date.now(), got: new Set() })
  }
  return open
}

/** Whether a printer that never answered is still waited for by `t`, pressed for another entry than `by`: only its own word settles that. */
function waitsFor (t: StopTarget, by: StopTarget): boolean {
  const mark = markOf(t, false)
  return !!mark && mark !== markOf(by, false) && keptKeys({ ...t, alsoBy: undefined }, mark, true).length > 0
}

function remember (mark: string | null, k: KeptKey) {
  if (mark && !unnamedGuess(k)) unanswered.set(mark, [...(unanswered.get(mark) ?? []).filter(other => !sameId(other.id, k.id)), k])
}

function show (phase: 'sending' | 'stopped' | 'failed', target: StopTarget, other: string | null = null, why: StopFailure | null = null, trying = false, sentTo = '') {
  // The notice must never cost the stop: an error here is reported and the press goes on.
  try {
    stopState.sentTo = sentTo
    stopState.phase = phase
    stopState.printerName = target.name
    stopState.apiUrl = target.apiUrl
    stopState.otherPrinter = other
    stopState.newIdentity = false
    stopState.setUpAfresh = false
    stopState.newName = ''
    stopState.newKnown = false
    stopState.nothingSent = false
    stopState.why = why
    // "Stopped" says a way there was.
    if (phase === 'stopped') stopState.noWay = false
    stopState.trying = trying
    if (target.otherHere) stopState.socketOther = phase === 'failed'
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
  try { noteStopPressed() } catch (error) { console.error('Emergency stop: a waiting install could not be ended', error) }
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
   * at that address, and is said of a printer with a new identity. Not for a page whose own entry is gone: it shows a name and
   * nothing live, and its old address has to say it is this one first (`StopTarget.lost`).
   */
  const namedOnPage = (): string | undefined => {
    try {
      if (!id || pressed.lost || !openAtPress || openAtPress !== Vue.$socket?.connection || isTransportApiUrl(apiUrl)) return undefined
      const here = pressed.store && connectedPrinter(pressed.store)
      if (!here || here.apiUrl !== apiUrl || !(samePrinter(here, pressed) || pressed.openAddress)) return undefined
      const there = socketSaid.get(openAtPress)?.id ?? keptFor(openAtPress)
      return there === idText(id) ? undefined : there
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
    /** For all that goes to this printer by its own ways: over once it has stopped, though a kept key's printer is still tried. */
    const ownWays = new AbortController()
    /** The same for each kept key: one of them may turn out to be this printer's. */
    const keyWays = new Map<KeptKey, AbortController>()
    let over = false
    /** The printer it was pressed for has confirmed. */
    let done = false
    let othersOut = false
    /** The printer answered some way, and did not stop. */
    let answered = false
    const tries: StopAttempt[] = []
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
    /**
     * Of those, with an id, the ones where a printer saved here as another one answered. Only that holds back a way to the
     * address that has not answered itself, such as the stop's own connection or the page's (`heldThere`). One nobody here
     * knows that took the stop there does not.
     */
    const savedOtherAt = new Set<string>()
    const heldThere = (address: string) => target.id ? savedOtherAt.has(address) : elsewhere.has(address)
    const notHeld = (address: string) => { elsewhere.delete(address); savedOtherAt.delete(address) }
    /** Of those, the ones known only by a saved printer's name, with no id of Control's own: never proof that the stop missed. */
    const guessed = new Set<string>()
    let other: string | null = null
    /** Its id is one nobody here knows. */
    let stranger = false
    const denied = deniedBy(target)
    /** A printer the person said it is not has its address, and nothing has been sent so far, that way or any other. */
    let deniedThere = false
    const had = markOf(target, false)
    const kept = keptKeys(target, had)
    const mark = had ?? (kept.length ? markOf(target, true) : null)
    const pressedAt = Date.now()
    /** The guesses this press goes by no longer, and their ways: they start again if the address names that printer after all. */
    const dropped = new Map<KeptKey, StopWay[]>()
    /** The sends by a guess, each with its own end: one that has left can still be answered once the guess is dropped. */
    const guessSends = new Map<StopAttempt, AbortController>()
    /** In this press, in the order of `events`: when the address first named the printer of a kept key, and when anybody else. */
    const namedAt = new Map<KeptKey, number>()
    const elseAt = new Map<KeptKey, number>()
    /** When the address itself took a stop. */
    const oks: number[] = []
    /**
     * Whether the printer of a guess has most likely been stopped: the address itself took a stop and named exactly that printer,
     * whichever came first, before anybody else named themselves there. No proof, so it changes nothing in this press. An
     * open connection that has not said who it is says nothing here: it may be older than a change of address, and another
     * printer's. One that has said so counts by its own word (`printerStopped`).
     */
    const signs = () => {
      for (const k of kept) {
        const before = elseAt.get(k) ?? Infinity
        if (oks.some(ok => Math.max(ok, namedAt.get(k) ?? Infinity) < before)) k.got.add(thisPress)
        else k.got.delete(thisPress)
      }
    }
    /** This press, in `KeptKey.got`. */
    const thisPress = {}
    const tookThere = () => {
      oks.push(++events)
      signs()
    }
    /** It was tried by this key, and has not answered. */
    const unheard = (k: KeptKey) => k.sends.length > 0 && !settled(k) && !saidNo(target, k, mark)
    /**
     * The address, or the connection open at the press, said it stopped, and `by` who that is, if it said so. It counts once
     * those that were tried by a kept key have stopped too: one of them may be the printer that was meant.
     */
    let heldWord: { by?: string | null, theirs?: boolean, at?: string } | null = null
    /** Who said at each address, in this press and over whichever connection, that it is there: its id, and what it is called. */
    const saidAt = new Map<string, Map<string, string | null | undefined>>()
    /**
     * Two different printers have named themselves at `address` in this press: then no answer from there is any one's word,
     * and none of them makes it "Stopped", in whichever order they came.
     */
    const twoNamed = (address: string | undefined) => (saidAt.get(address ?? '')?.size ?? 0) > 1
    /**
     * The addresses where one named itself that cannot be told to be this one: by another real name, or, for a printer saved
     * without an id, with an id that another saved entry holds. It gets the stop by its own rules (`isAnother`), but no word from
     * there makes this one "Stopped" (KAN-14331). For a printer with an id only a name that comes without one counts, as an id
     * says who it is whatever it calls itself (KAN-14344).
     */
    const strangeAt = new Set<string>()
    const isStrange = (id: string | null, name?: string | null): boolean => {
      try {
        const called = realName({ apiUrl, name: name ?? '' })
        if (ownId) {
          const own = everySaved().filter(i => holds(i, ownId)).map(realName).filter(Boolean)
          return !id && !!called && !!own.length && !own.includes(called)
        }
        const mine = ownEntry()
        const own = realName(mine)
        if (own && called && own !== called) return true
        if (id) return savedPrinters().some(i => holds(i, id))
        // A name alone, and the entry has none of its own: another saved printer's.
        return !own && !!called && everySaved().some(i => i !== mine && realName(i) === called)
      } catch {
        return false
      }
    }
    const holds = (i: SavedEntry, id: string) => typeof i.endpointId === 'string' && sameId(i.endpointId, id)
    /** No word from `address` is that of one printer, known to be the one meant. */
    const mixed = (address: string | undefined) => twoNamed(address) || strangeAt.has(address ?? '')
    /**
     * Its own id: the only one an address's word can prove. One heard at the address, before the press (`heard`) or during it
     * (`lateId`), may be another printer's by now: it opens that printer's own ways, but proves nothing (KAN-14154, KAN-14344).
     */
    const ownId = target.heard ? null : target.id || null
    /** The address on whose word alone this one was said to be stopped. */
    let provenAt: string | undefined
    /** A way by its own key has said so: that stands, whoever names themselves at an address, before it or after. */
    let keyProven = false
    const prove = (at: string | undefined) => {
      if (at) {
        if (!keyProven) provenAt ??= at
        return
      }
      keyProven = true
      provenAt = undefined
    }
    /** Until when another printer's name at that address takes "Stopped" back. */
    let mayTakeBackUntil = pressedAt + (asksFirst ? ASKS_FOR_MS : CANCEL_AFTER_MS)
    /** It was taken back: no later answer says "Stopped" again, but the printer's own key (KAN-14331). */
    let tookBack = false
    /** Whether "Stopped" stands, once it was said. */
    const stands = () => keyProven || !(tookBack || mixed(provenAt))
    /** Whatever goes wrong in noting a name, it must cost neither a stop nor the answer it came with (KAN-14344). */
    const noteSaid = (address: string, id: string | null | undefined, name?: string | null) => {
      // Only this press's own record, and what takes its "Stopped" back: that runs on for as long as it may (`withdraw`),
      // also once the press is over. Nothing here is kept for another press.
      try {
        noteName(address, id, name)
        // This one has named itself at its own address again: what was said of another printer there no longer stands.
        if (address === target.apiUrl && sameId(ownId, id)) unsayThere()
      } catch (error) { console.error('Emergency stop: who named itself at the address could not be noted', error) }
    }
    /**
     * Another printer saved here has answered at this one's own address, and nothing has confirmed this one: said at once, while
     * the address is still asked (`backThere`). A later proof says "Stopped". Words only: no send waits for them.
     * "A different printer is at <Name>'s address" stands through later silence as long as nobody else has answered since.
     */
    const sayThere = () => {
      if (done || over || other || shown !== press || stopState.phase === 'idle' || stopState.phase === 'stopped') return
      if (stopState.phase !== 'failed') {
        show('failed', press.target, null, verdict(), true, sentTo())
        stopState.nothingSent = nothingLeft()
      }
      stopState.savedThere = true
    }
    const unsayThere = () => {
      if (shown === press && stopState.savedThere) stopState.savedThere = false
    }
    const noteName = (address: string, id: string | null | undefined, name?: string | null) => {
      if (provenByName(address)) return
      const strange = isStrange(id ?? null, name)
      if (!id && !strange) return
      const ids = saidAt.get(address) ?? new Map<string, string | null | undefined>()
      const isNew = !ids.has(idText(id))
      if (id) saidAt.set(address, ids.set(idText(id), name))
      if (strange) {
        strangeAt.add(address)
        if (shown === press && !done) stopState.answersAs = calledElse(name)
      }
      if (!mixed(address)) return
      const known = ownId ? [...ids].find(([one]) => !sameId(ownId, one)) : undefined
      // One without an id is another by its name. With no id of its own it is the one that came after "Stopped" was said on the
      // other one's word.
      if (known) sayOther(known[1], known[0])
      else if (ownId ? strange : done && isNew) sayOther(name, id ?? '')
      withdraw(address)
    }
    /** Another printer is at `address`: "Stopped" by the word of that address does not hold. */
    const withdraw = (address: string) => {
      if (!tookBack && provenAt === address && !provenByName(address) && Date.now() < mayTakeBackUntil) takeBack(address, true)
    }
    /** Who the open connection said it is, once this one has stopped by its word (`stoppedBeside`). */
    let stoppedId: string | null = null
    /** With this one stopped: the kept keys whose printer has still not answered. */
    const silentNow = () => kept.filter(k => !sameId(k.id, stoppedId) && unheard(k))
    /** Another press was confirmed at the address: nothing more of this one goes there. */
    let addressDone = false
    /** What that one calls itself, and whether it is a printer known here after all: the one the page shows. */
    let strangerName = ''
    let strangerKnown = false
    /** It goes by the real name of the one that is meant. */
    let strangerIsNamesake = false
    const isNamesake = (name: string | null): boolean => {
      // Only for the words: it must not cost what follows.
      try {
        // Its saved name, or the last one the printer gave itself, in the lists or at an address in this press; a default name
        // is none (`realName`). A nickname the person gave it is not a name the printer gave.
        const said = [...saidAt.values()].flatMap(at => [...at].filter(([id]) => sameId(id, ownId)).map(([, n]) => n))
        const given = [...(ownId ? routes?.namesGiven?.(ownId) ?? [] : []), ...said].flatMap(n => typeof n === 'string' && n ? [{ apiUrl, name: n }] : [])
        const own = everySaved().filter(i => !!ownId && holds(i, ownId)).concat({ apiUrl, name: target.savedName ?? target.name }, ...given)
        return !!name && own.some(i => sameName(i, { apiUrl, name }))
      } catch { return false }
    }
    /** Nothing but that address is left to try: the words say so at once. */
    let alone = false
    /** An answer came and who gave it is being asked, for at most WHO_LIMIT_MS: nothing more is sent until that is known. */
    const questions = new Set<Promise<unknown>>()
    const holdUntil = Date.now() + HOLD_MS
    const holding = () => questions.size > 0 && !other && Date.now() < holdUntil

    const expiry = () => socketStopped ? new DOMException('The stop is confirmed.', 'AbortError') : new RequestExpired()
    const end = () => {
      if (over) return
      over = true
      live.delete(press)
      // Once it is known whether the address is asked once more.
      Promise.resolve().then(settleNames)
      clearInterval(look)
      for (const timer of timers) clearTimeout(timer)
      // A stop still queued on a way that went quiet must not land later, after a restart: the reason takes the connection
      // it is queued on down with it, and a socket that has said nothing since it took the stop is let go of.
      // Confirmed over the cloud's socket, the other copy on that connection is only spare: an ordinary reason leaves the
      // connection Control watches the printer on up (KAN-9748).
      const expire = () => {
        for (const ways of [ownWays, ...keyWays.values(), ...(learned ? [learned.ways] : []), abort]) ways.abort(expiry())
      }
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
      return !!said && isAnother(said.id, apiUrl)
    }
    /** Whether `id`, named on a connection to `apiUrl`, is a printer this stop is not for. */
    const isAnother = (id: string, apiUrl: string) => {
      if (denied.includes(id)) return true
      const meant = idText(target.id || target.lateId?.())
      // An id nobody here knows may be the printer meant, installed afresh: the stop goes over its socket too, which is at
      // the address it goes to anyway. What it answers never proves the printer meant (`namedBySocket`).
      return meant ? id !== meant && !isOnPage(id) && knownOther(id) : anotherSaved(id, apiUrl)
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
    /** All of them, whatever the press was given: only for who is called what, never for where a stop goes. */
    const everySaved = (): SavedEntry[] => routes?.saved?.() ?? savedPrinters()
    /** The saved entry without an id that was pressed: the very one, where several are saved at one address. */
    const ownEntry = (): SavedEntry | undefined => {
      const { entry } = target
      if (entry && typeof entry === 'object') return entry as SavedEntry
      const saved = savedPrinters()
      return (entry ? saved.find(i => i.stopMark === entry) : undefined) ?? saved.find(i => i.apiUrl === target.apiUrl && !i.endpointId)
    }
    /**
     * By the names rule (`namesDiffer`): whether `id` is that of a different printer saved here than the one at `apiUrl`, where
     * this press has no id. Only two real names that differ tell two printers apart: anything less may be one printer at
     * two addresses, and in doubt it sends. A list that cannot be read names no other.
     */
    const anotherSaved = (id: string, apiUrl: string) => {
      try {
        const saved = savedPrinters()
        const mine = saved.find(i => i.apiUrl === apiUrl)
        return saved.some(i => typeof i.apiUrl === 'string' && i.apiUrl !== apiUrl && typeof i.endpointId === 'string' &&
          i.endpointId.toLowerCase() === id && namesDiffer(i, mine))
      } catch {
        return false
      }
    }
    /**
     * The ids that have been named at the address and that can be this press's printer: its own id where it has one; with none,
     * not one the person said it is not, nor another saved printer's. The connection open at the press may have named itself
     * before it.
     */
    const namedHere = new Set<string>()
    /** Of those, the ones that settle a press without an id: from the connection open at the press, or its entry's own key. */
    const itsOwn = (id: string) => sameId(id, socketSaid.get(openAtPress ?? {})?.id) || kept.some(k => k.own && sameId(k.id, id))
    const namedThere = (address: string, id: string | null | undefined) => {
      // Never at the cost of the stop: in doubt nobody is noted.
      try {
        if (!id || address !== target.apiUrl) return
        const own = ownId
        const named = idText(id)
        if (own ? sameId(own, named) : !denied.includes(named) && !anotherSaved(named, address)) namedHere.add(named)
      } catch (error) { console.error('Emergency stop: who is at the address could not be noted', error) }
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
        // It has named itself at that address, though nothing goes over it. One that has closed says nothing of who is there now.
        if ((connection as { readyState?: number }).readyState === PRINTER_SOCKET_OPEN) noteSaid(apiUrl, socketSaid.get(connection)?.id, socketSaid.get(connection)?.name)
        // What it named is not held as what this address first said.
        if (firstSaid.get(apiUrl)?.id === socketSaid.get(connection)?.id) firstSaid.delete(apiUrl)
        if (connection === Vue.$socket?.connection) Vue.$socket.close?.()
        sayOther(socketSaid.get(connection)?.name, socketSaid.get(connection)?.id ?? '')
      } catch (error) {
        console.error('Emergency stop: the other printer\'s connection could not be left', error)
      }
    }
    /** Another printer's name, '' where it has none or says nothing beside the one that was meant. */
    const calledElse = (called: string | null | undefined): string => {
      // Without the serial that `nameOf` puts behind a name.
      const plain = (name: string | undefined) => (name ?? '').split(' · ')[0].trim().toLowerCase()
      const name = stopName(called)
      return name === NO_NAME || [target.name, target.savedName].some(own => plain(own) === plain(name)) ? '' : name
    }
    /** Says that a different printer, which calls itself `called`, is at the address. `id`: '' where it gave none, so nobody here knows it. */
    const sayOther = (called: string | null | undefined, id: string) => {
      if (shown !== press) return
      const unknown = !id || !knownOther(id)
      // One that is known here comes first: its own stop is on this page.
      if (unknown && stopState.socketOther && !stopState.stranger) return
      stopState.stranger = unknown
      stopState.socketOther = true
      const name = calledElse(called)
      if (!unknown && !stopState.there) stopState.there = name
    }

    const press: Press = {
      // What Try again presses: judged afresh then, by who named itself last. With what tells its kept keys.
      target: mark ? { ...again, entry: mark } : kept.length ? { ...again, tried: kept } : again,
      stopped: (overMuon3dSocket = false) => {
        if (done && !stands()) return end()
        socketStopped = socketStopped || overMuon3dSocket
        // Said and put away already: that the silent one has answered since is no news.
        const read = done && stopState.phase === 'idle'
        done = true
        clearMarks()
        end()
        if (shown === press && !read) show('stopped', press.target, other, null, false, sentTo())
        sayAlso()
        resolve('stopped')
      },
      deny: () => {
        const silent = silentNow()
        for (const k of silent) {
          try { if (mark) routes?.sayNot?.(mark, k.id) } catch (error) { console.error('Emergency stop: the answer could not be saved', error) }
        }
        if (mark) unanswered.set(mark, (unanswered.get(mark) ?? []).filter(k => !silent.includes(k)))
        end()
        sayAlso()
        if (shown === press) stopState.silentOther = false
      },
      addressStopped: (by, overMuon3dSocket, at) => {
        if (twoNamed(at)) return
        // Where the address is only being asked for this one, nobody else's word there says that it has stopped, and the
        // question stays open: nothing goes there but to this one (row 21b).
        if (asksFirst && !sameId(target.id, by)) return
        const own = target.learned ? null : ownId
        if (learned && sameId(learned.id, by)) learnedStopped(learned)
        // Another press's confirmation counts here only with the same id, or, where this press has none, when it is that of the
        // connection open at the press, or of its entry's own key (KAN-14331). Otherwise this one is "not confirmed" until its
        // own answer. Either way nothing more goes there.
        const forMe = ownId ? sameId(ownId, by) : !!by && namedHere.has(idText(by)) && itsOwn(by) && !mixed(at)
        if (own ? sameId(own, by) : done ? !silentNow().length : forMe && !kept.some(k => !sameId(k.id, by) && unheard(k))) {
          prove(at)
          return press.stopped(overMuon3dSocket, by)
        }
        addressDone = true
        if (done) return
        if (!own && (forMe || kept.some(unheard))) return holdBack(by, forMe, true, at)
        otherWays()
        // What this press has sent there is not confirmed by that word, and the notice says so now.
        if (tries.some(t => t.left && t.address === target.apiUrl)) {
          unproven = target.apiUrl
          doubted.add(unproven)
          sayUnproven()
        }
      },
      keyDone: (id, reason, mine) => {
        const ended = kept.filter(k => sameId(k.id, id) && hasStopped(k))
        if (!ended.length) return
        for (const k of ended) keyWays.get(k)?.abort(reason)
        sayAlso()
        reword()
        // What only waited for that printer waits no more.
        if (mine || over) return
        if (done) conclude(stoppedId)
        else if (heldWord && heldStands()) conclude(heldWord.by, false, heldWord.at)
      },
      heard: (connection, said) => {
        backOnSocket(connection, said)
        const answer = owed.get(connection)
        if (!answer) return
        owed.delete(connection)
        if (!said) return
        namedThere(answer.address, said.id)
        noteSaid(answer.address, said.id, said.name)
        printerStopped(said.id, expiry(), press)
        const another = namesAnother(connection, answer.address)
        if (another) leaveSocket(connection, answer.address)
        if (answer.meant || another) return namedBySocket(said, answer.address, answer.address, answer.meant, connection)
        // With no id: only what was seen earlier differs, so it is not confirmed and nothing more is made of it.
        if (answer.earlier && said.id !== answer.earlier) return judge(answer.address, { who: 'unknown' })
        if (connection !== openAtPress && !isByName(said)) return judge(answer.address, { who: 'unknown' })
        confirmed(said.id, connection === openAtPress, answer.address)
      }
    }

    /**
     * Whether what confirmed this press is also word of the card's printer: by the id each of them was pressed with. What an
     * address says meanwhile settles nobody else's card (KAN-14331). With no id here it is what the connection open at the
     * press has named, and with none on either side only the same saved entry: two of them can share an address.
     */
    const wordFor = (marked: StopTarget) => {
      if (marked === target) return true
      if (marked.id && !marked.heard) return ownId ? sameId(marked.id, ownId) : namedHere.has(idText(marked.id)) && itsOwn(marked.id)
      return !ownId && sameEntry(marked.entry, target.entry)
    }
    /** Never by the object alone: Try again carries the entry's mark, and the list may have been read anew since (KAN-14344). */
    const sameEntry = (a: StopTarget['entry'], b: StopTarget['entry']): boolean => {
      if (!a || !b) return false
      try { return a === b || !!routes?.sameEntry?.(a, b) } catch { return false }
    }
    const clearMarks = () => {
      for (const [key, marked] of Object.entries(stopMarks.failed)) {
        if (samePrinter(marked, target) && wordFor(marked) && !waitsFor(marked, target)) markStopped(key, marked)
      }
    }

    /**
     * The connection that was open at the press took the stop and has said who it is, so this one has stopped, and it is said.
     * A printer tried by a kept key is silent: that is said beside it, and the stop goes on to that one alone, until it answers
     * or the time is over.
     */
    const stoppedBeside = (by: string, at?: string) => {
      stoppedId = by
      if (at) prove(at)
      done = true
      // Before anything else: nothing more may reach the one that has stopped, not even after its restart. What goes by its key
      // has ended already (`printerStopped`).
      ownWays.abort(expiry())
      clearMarks()
      for (const p of [...live]) if (p !== press && samePrinter(p.target, target)) p.addressStopped(by, socketStopped, at)
      otherWays()
      if (shown === press) show('stopped', press.target, other, null, false, sentTo())
      resolve('stopped')
      for (const k of kept) if (k.sends.length && !sameId(k.id, by)) otherNamed(k)
      sayAlso()
      askOnceMore(by)
    }

    /**
     * "Stopped" was said on the word of an address, or of a connection to one: who is there is asked once more, after it
     * (KAN-14331). Nothing waits for that and nothing is sent for it: the ways have ended. Another printer that names itself
     * there takes "Stopped" back. What the printer's own key or certificate proves is not asked about, and a press that was
     * settled by another one's word leaves the question to that one.
     */
    let onceMore: 'open' | 'over' | null = null
    const askOnceMore = (by?: string | null) => {
      const address = provenAt
      if (onceMore || !address || provenByName(address) || !routes || !stands()) return
      onceMore = 'open'
      mayTakeBackUntil = Math.max(mayTakeBackUntil, Date.now() + ONCE_MORE_MS)
      const meant = ownId || by
      const late = new Promise<null>(resolve => setTimeout(resolve, ONCE_MORE_MS, null))
      Promise.race([askFor(address, meant || NO_PRINTER), late]).then(found => {
        if (found?.who === 'this') noteSaid(address, meant)
        if (found?.who === 'unknown') noteSaid(address, null, found.name)
        if (found?.who !== 'other') return
        // Where nobody has said who the one that stopped is, only a printer that can be told from the one meant counts.
        if (!meant && !(found.id && isAnother(found.id, address))) return noteSaid(address, found.id, found.name)
        anotherAnswers(address, found)
        if (!stands()) return
        sayOther(found.name, found.id ?? '')
        withdraw(address)
      }).catch(error => { console.error('Emergency stop: the address could not be asked once more', error) }).then(() => {
        onceMore = 'over'
        settleNames()
      })
    }
    /** What the page hears of who is at an address, over its own connection or right after that opened, counts here too. */
    const forgetNames = hearNames(noteSaid)
    // They may take "Stopped" back for as long as anything may (`mayTakeBackUntil`), not only while the press lasts.
    const settleNames = () => { if (over && onceMore !== 'open') setTimeout(forgetNames, Math.max(0, mayTakeBackUntil - Date.now())) }
    /**
     * The press is over, the second asked once more included: from now on nothing is sent, held or kept for another press.
     * What shows another printer at the address still takes "Stopped" back for as long as it may (`withdraw`).
     */
    const pressOver = () => over && onceMore !== 'open'
    /**
     * An answer that came once the press was over. Another printer there takes "Stopped" back while it may (`withdraw`);
     * where "Stopped" stands, it is named beside it. Words only: nothing is sent, held or noted for another press.
     */
    const lateWord = (address: string, found: Who) => {
      if (found.who !== 'other') return
      noteSaid(address, found.id, found.name)
      // Ended not confirmed: the other printer that took it is named, on this press's own notice only.
      if (!done) {
        judgeStranger(found.name, found.id)
        if (shown === press) {
          nameAsSaved()
          show('failed', press.target, other, 'elsewhere', false, sentTo())
          sayStranger()
        }
        return
      }
      withdraw(address)
      if (stands()) sayTookToo(found.name)
    }

    /** Not called stopped yet: a printer tried by a kept key has not answered (`heldWord`). */
    const holdBack = (by: string | null | undefined, counts = true, theirs = false, at?: string) => {
      if (by) for (const k of kept) if (k.sends.length && !sameId(k.id, by)) otherNamed(k)
      // A word that is not this press's own never becomes "Stopped" later either.
      // Another press's word does not take the place of one this press got itself.
      if (counts && !(theirs && heldWord && !heldWord.theirs)) heldWord = { by, theirs, at }
      // "Sent to" that address only where something was: one that is asked first may have had nothing (row 21b).
      if (tries.some(t => t.left && t.address === target.apiUrl)) {
        unproven = target.apiUrl
        doubted.add(unproven)
      }
      otherWays()
      sayUnproven()
    }

    /**
     * Whether the word that is waiting still counts: another press's does not once this one has an id that is not its, nor
     * an address's once two have named themselves there.
     */
    const heldStands = () => {
      if (mixed(heldWord?.at)) return false
      const meant = target.id || target.lateId?.()
      return !heldWord?.theirs || !meant || sameId(meant, heldWord.by)
    }

    /**
     * The printer's own word. It also settles every other press for it, so no straggler is sent after a restart. `by` is the
     * id it was told from, when there is one: while a printer tried by a kept key is silent, nobody else's word is enough, nor
     * one that does not say whose it is. Only the connection `open` at the press is believed about itself (`stoppedBeside`).
     * `at`: the address it was told from, over whatever connection; none for a way by the printer's own key.
     */
    const confirmed = (by?: string | null, open = false, at?: string) => {
      const id = by || (target.learned ? null : ownId)
      if (at && mixed(at)) return notConfirmedAt(at)
      if (!at) prove(undefined)
      if (id) printerStopped(id, expiry(), press)
      conclude(by, open, at)
    }
    /** What that comes to for this press. Drawn again when a printer that was waited for has stopped: that is no new word of `by`. */
    const conclude = (by?: string | null, open = false, at?: string) => {
      // Somebody else named itself there: nothing more goes by a guess.
      if (by) {
        for (const k of kept) {
          if (sameId(k.id, by)) continue
          elseNamed(k)
          if (unnamedGuess(k)) drop(k)
        }
      }
      if (done && silentNow().length) return sayAlso()
      // Taken back meanwhile: nothing makes it "Stopped" again, but its own key.
      if (done && !stands()) return end()
      if (!done && kept.some(k => !sameId(k.id, by) && unheard(k))) return open && by ? stoppedBeside(by, at) : holdBack(by, true, false, at)
      if (mark) unanswered.delete(mark)
      for (const p of [...live]) if (p !== press && samePrinter(p.target, target)) p.addressStopped(target.learned ? by : ownId || by, socketStopped, at)
      if (at) prove(at)
      press.stopped(false, by)
      askOnceMore(by)
    }

    /** For a printer without an id: whether one the person said it is not is at `address`. That it is the right one, nothing says. */
    const whoIsNot = async (address: string, said?: StopSaid): Promise<Awaited<ReturnType<StopRoutes['whoIsAt']>>> => {
      // Only by its own answer now, never by what a connection said: a silent address gets the stop.
      const there = (await (said ? compared(said, denied) : routes?.whoIsAt(address, denied)))?.who === 'this'
      return there ? { who: 'other', name: null } : { who: 'unknown' }
    }

    /** Says which printers may have been stopped as well, by a kept key, once another one is known to have the address. */
    const sayAlso = () => {
      if (shown !== press || !kept.length) return
      // The notice must never cost the stop.
      try {
        stopState.silentOther = done && silentNow().length > 0
        stopState.mayDeny = !!mark
        stopState.alsoSent = alsoNames()
      } catch (error) { console.error('Emergency stop: the notice could not be updated', error) }
    }
    const alsoNames = () => {
      // One that is said to be silent is not said to be stopped, perhaps, in the same breath.
      const sent = kept.filter(k => (k.otherThere || (k.guess && metAt !== k.id)) && k.sends.some(t => t.left && !t.refused) && !(stopState.silentOther && unheard(k)))
      // By the very name of the one that was meant it would say the wrong thing.
      const names = sent.map(k => routes?.nameOf?.(k.id)).filter(name => name && ![target.name, target.savedName].includes(name))
      const nameless = sent.length - names.length
      if (names.length && nameless) names.push(nameless > 1 ? 'other printers' : 'another printer')
      return sent.length ? names.join(' and ') : null
    }
    /** Remembers who named itself at the address just now, when it was asked for `id`. */
    const noteWho = (address: string, found: Who | undefined, id: string) => {
      try {
        if (found?.who === 'this') {
          namedThere(address, id)
          noteSaid(address, id)
          noteSeen(id, address)
        } else if (found?.who === 'other') {
          namedThere(address, found.id)
          noteSaid(address, found.id, found.name)
          if (found.id) noteSeen(found.id, address)
          else noteAnotherThere(address)
        }
      } catch (error) { console.error('Emergency stop: who is at the address could not be kept', error) }
    }
    /** Which printer of the kept keys said it is at this target's address. */
    let metAt: string | null = null
    /** It is this one that is at the address: its refusal is the refusal of the one that was pressed. */
    const met = (k: KeptKey) => {
      metAt = k.id
      namedThere(target.apiUrl, k.id)
      if (!namedAt.has(k)) namedAt.set(k, ++events)
      signs()
      if (k.guess) nameGuess(k)
      if (!k.sends.some(t => t.refused)) return
      answered = true
      sayLast()
    }
    /** The address named exactly the printer of a guess: from here on it is the one that was meant, tried until it answers. */
    const nameGuess = (k: KeptKey) => {
      k.named = { at: pressedAt, network: networkNow() }
      if (k.sends.length) remember(mark, k)
      const ways = dropped.get(k) ?? []
      dropped.delete(k)
      if (over) return
      pending += ways.length
      for (const way of ways) go(way, k)
    }
    /** Nothing more goes by a guess that no longer holds, nor what has not left yet. */
    const drop = (k: KeptKey) => {
      if (dropped.has(k)) return
      dropped.set(k, [])
      for (const send of k.sends) if (!send.left) guessSends.get(send)?.abort(new RequestExpired())
    }
    /** The printer of a kept key refused. Unless it is the one at the address, that is no word of the one that was pressed. */
    const refusedBy = (k: KeptKey, attempt: StopAttempt) => {
      if (metAt === k.id) return noteRefused(attempt)
      attempt.refused = true
      reword()
    }
    const elseNamed = (k: KeptKey) => { if (!elseAt.has(k)) elseAt.set(k, ++events) }
    /** Another printer has the address: the entry keeps this key no longer. A stop already tried by it goes on until it is answered. */
    const otherNamed = (k: KeptKey) => {
      elseNamed(k)
      if (unnamedGuess(k)) drop(k)
      if (k.otherThere) return
      k.otherThere = true
      if (sameId(k.id, press.target.alsoBy)) press.target = { ...press.target, alsoBy: undefined }
      sayAlso()
      reword()
      try { routes?.forgetAlso?.({ ...target, alsoBy: k.id }) } catch (error) { console.error('Emergency stop: a kept key could not be forgotten', error) }
    }
    /**
     * Whether the stop may go by a kept key too. At once, unless what is known already puts another printer at the address: the
     * address is asked meanwhile. One that was tried before, and has not answered, is not held back by that. The address itself
     * never waits. A guess goes by `checkGuess` instead, until the address has named it.
     */
    const decide = async (k: KeptKey): Promise<boolean> => {
      const { apiUrl } = target
      const tried = k.sends.length > 0
      if (!apiUrl || !routes) return true
      const now = nowAt(apiUrl)
      if (now ? !sameId(now, k.id) : routes.anotherAt?.(apiUrl, k.id)) otherNamed(k)
      else if (!now) {
        Promise.resolve(routes.whoIsAt(apiUrl, k.id)).then(found => {
          noteWho(apiUrl, found, k.id)
          if (found?.who === 'other') otherNamed(k)
          else if (found?.who === 'this') met(k)
        }).catch(error => { console.error('Emergency stop: a kept key could not be checked', error) })
      }
      return tried || !!k.named || !k.otherThere
    }
    const decisions = new Map<KeptKey, Promise<boolean>>()
    /** Decided once a press, for all the ways by one key together. */
    const mayGoBy = (k: KeptKey) => {
      const decision = decisions.get(k) ?? decide(k)
      decisions.set(k, decision)
      return decision
    }

    /**
     * Whether the stop may go by a guess, the key of another saved entry or of a printer that has not proved itself: asked right
     * before every send. It may once the address names exactly that printer. One exception: the address names nobody now, nobody
     * else did in this press, and that printer was the last to name or prove itself there on this network. Behind a login of its
     * own it may take no plain stop, and this is the only way left; it may be the wrong one, and a lost stop is worse. Whatever
     * goes wrong here, a guess is not sent.
     */
    const checkGuess = async (k: KeptKey): Promise<boolean> => {
      const { apiUrl } = target
      if (!apiUrl || !routes || barred(k)) return false
      if (anotherNow(k)) {
        otherNamed(k)
        return false
      }
      const found = await routes.whoIsAt(apiUrl, k.id)
      noteWho(apiUrl, found, k.id)
      if (found.who === 'other') otherNamed(k)
      else if (found.who === 'this') met(k)
      return found.who !== 'other' && stillHolds(k)
    }
    /** A guess is for an entry without an id of its own, and never against the person's word. */
    const barred = (k: KeptKey) => {
      const own = target.id || target.lateId?.()
      return (!!own && !sameId(own, k.id)) || readNo(target, k, mark)
    }
    /** Whether what is known already puts another printer at the address. */
    const anotherNow = (k: KeptKey) => {
      const now = nowAt(target.apiUrl)
      return now ? !sameId(now, k.id) : !!routes?.anotherAt?.(target.apiUrl, k.id)
    }
    /** What `checkGuess` asks for, by what is known this very moment: also right before a way that took its time sends. */
    const stillHolds = (k: KeptKey) => {
      review(k)
      if (!unnamedGuess(k)) return true
      try {
        return !dropped.has(k) && !k.otherThere && !barred(k) && !anotherNow(k) && seenThere(k.id, target.apiUrl)
      } catch { return false }
    }
    const checks = new Map<KeptKey, Promise<boolean>>()
    /** One question for all the ways by one key that are about to send. The next send asks anew. */
    const guessHolds = async (k: KeptKey): Promise<boolean> => {
      const check = checks.get(k) ?? checkGuess(k)
      checks.set(k, check)
      try { return await check } catch (error) {
        console.error('Emergency stop: a guessed key could not be checked, and is not used', error)
        return false
      } finally {
        if (checks.get(k) === check) checks.delete(k)
      }
    }

    /** What a printer said on the stop's own connection, as the answer to whether it is `id`, or one of several. */
    const compared = (said: StopSaid, id: string | string[]): Who =>
      [id].flat().some(one => sameId(one, said.id)) ? { who: 'this' } : { who: 'other', name: said.name, id: said.id }
    /** Whether `id` is at the address. A question that cannot be asked names nobody: the address and the other ways go on. */
    const askFor = async (address: string, id: string | string[], said?: StopSaid): Promise<Who> => {
      if (said) return compared(said, id)
      try { return await routes?.whoIsAt(address, id) ?? { who: 'unknown' } } catch (error) {
        console.error('Emergency stop: the address could not be asked', error)
        return { who: 'unknown' }
      }
    }
    /** Asks for each of them whether it is the one there now. Another one there says nothing: it may be the right one. */
    const askKept = async (address: string, said?: StopSaid): Promise<string | null> => {
      if (!kept.length || address !== target.apiUrl) return null
      const found = await Promise.all(kept.map(k => askFor(address, k.id, said)))
      kept.forEach((k, i) => { if (found[i]?.who === 'other') otherNamed(k) })
      const there = kept.find((_, i) => found[i]?.who === 'this')
      if (there) met(there)
      noteWho(address, there ? { who: 'this' } : found.find(f => f?.who === 'other'), there?.id ?? '')
      return there?.id ?? null
    }

    /** The address has answered as another printer, whatever it was asked for: nothing more goes there by itself. */
    const anotherAnswers = (address: string, found: { id?: string, name: string | null }) => {
      noteSaid(address, found.id, found.name)
      // Once the press is over, the second asked once more included, that is all: it may still take "Stopped" back, but
      // nothing is held or kept from it, for this press or for another one (`pressOver`).
      if (pressOver()) return
      // With no id of Control's own it is the only way there is: marked only once a stop has gone there. One with an id
      // nobody knows may be the printer meant, installed afresh: it gets the stop until it has taken it (`someoneElse`).
      if (target.id ? !isAfresh(found.id) : denied.length || tries.some(t => t.left && t.address === address)) {
        elsewhere.add(address)
        if (target.id) savedOtherAt.add(address)
        // One the person said it is not has named itself there: that is no guess by a name.
        if (!target.id && !denied.length) guessed.add(address)
      }
      noteAnotherThere(address, found.id)
      reword()
      try {
        if (!!target.id && address === target.apiUrl && !!found.id && !isAfresh(found.id)) sayThere()
      } catch (error) { console.error('Emergency stop: the notice could not be updated', error) }
    }

    const asked = new Map<string, Asked>()
    /**
     * Who is at `address`: asked beside each stop that goes there, never before it. Only a question still open or answered
     * just now is shared. One that got no answer says nothing about later, and "this one" stops being true with time.
     * `said`: it has said so on the stop's own connection, so nobody is asked, and it is for that connection alone.
     */
    const whoIsAt = (address: string, said?: StopSaid) => {
      const sharing = said ? undefined : asked.get(address)
      if (sharing) return sharing.answer
      // By the id that is known now, not the first one that was learned: one that names itself there with a newer id is no
      // other printer for that, and goes on getting the stop. Neither of them confirms anything (`ownId`, KAN-14344).
      const expected = target.id || target.lateId?.()
      // With no id for this press, what was seen earlier may only refuse the word, never give it, and never holds the stop
      // back: an address is another printer's only where it names a different printer saved here, by the names rule.
      const known = expected ? null : firstThere(address) ?? knownThere(address) ?? (othersSaved(address) ? NO_PRINTER : null)
      const unknown: Who = { who: 'unknown' }
      const answer: ReturnType<StopRoutes['whoIsAt']> = denied.length
        ? whoIsNot(address, said)
        : !routes || !(expected || known || kept.length)
            ? Promise.resolve(unknown)
            : expected
              ? said ? Promise.resolve(compared(said, expected)) : routes.whoIsAt(address, expected)
              // One of the kept keys' printers may be there and say so: then it is not known to be another one, no more.
              : Promise.all([askKept(address, said), known ? askFor(address, known, said) : unknown])
                .then(([id, found]) => {
                  // Whoever it is has named itself there, though nothing is known against it (KAN-14331).
                  noteSaid(address, found.who === 'other' ? found.id : found.who === 'this' ? known : null, found.name)
                  // The one whose key was saved by this entry's own network name: as good as a known id.
                  if (kept.some(k => k.own && sameId(k.id, id))) return { who: 'this' as const }
                  return !id && found.who === 'other' && !!found.id && anotherSaved(found.id, address) ? found : unknown
                })
      if (!said) asked.set(address, { at: Date.now(), answer })
      answer.then(found => {
        if (found.who === 'other') return anotherAnswers(address, found)
        if (found.who === 'this') {
          // It has answered by its own id: there is a way, whether or not anything is sent by it again.
          usedAWay()
          namedThere(address, expected || metAt)
          noteSaid(address, expected || metAt)
          // Kept for later presses: only while this one is not over (`pressOver`).
          if (!pressOver()) noteSeen(expected || metAt, address)
        }
        if (found.who === 'unknown') noteSaid(address, null, found.name)
        const forget = () => { if (asked.get(address)?.answer === answer) asked.delete(address) }
        if (found.who === 'unknown') forget()
        else setTimeout(forget, WHO_STANDS_MS)
      }).catch(error => { console.error('Emergency stop: who is at the address could not be noted', error) })
      return answer
    }

    type Who = Awaited<ReturnType<StopRoutes['whoIsAt']>>
    interface Asked { at: number, answer: Promise<Who> }

    const askedSince = new Map<string, Asked>()
    /**
     * The same for a stop that went out at `since`, over a connection made during the press or by a request sent again: only an
     * answer asked since then says who took it (KAN-14331). Where the one that is shared is older, the address is asked for this
     * stop alone. Nothing is held for that. As with every answer, an address that says it is another printer gets nothing more.
     */
    const askedBefore = (address: string, since: number) => (asked.get(address)?.at ?? since) < since
    const whoSince = (address: string, since: number): Promise<Who> => {
      if (!askedBefore(address, since)) return whoIsAt(address)
      const newer = askedSince.get(address)
      if (newer && newer.at >= since) return newer.answer
      const answer = askQuietly(address)
      askedSince.set(address, { at: Date.now(), answer })
      const forget = () => { if (askedSince.get(address)?.answer === answer) askedSince.delete(address) }
      answer.then(found => { if (found.who === 'unknown') forget(); else setTimeout(forget, WHO_STANDS_MS) }, forget)
      return answer
    }
    /** Held to the id of the press, or to an entry's own key: what the address says cannot be the id it is held to. */
    const askQuietly = async (address: string): Promise<Who> => {
      const ids = ownId ? [ownId] : kept.filter(k => k.own).map(k => k.id)
      const found = await askFor(address, ids.length > 1 ? ids : ids[0] ?? NO_PRINTER)
      if (found.who === 'this' && ids.length === 1) noteSaid(address, ids[0])
      if (found.who === 'unknown') noteSaid(address, null, found.name)
      if (found.who !== 'other') return found
      if (!ownId && !(found.id && isAnother(found.id, address))) {
        noteSaid(address, found.id, found.name)
        return { who: 'unknown' }
      }
      anotherAnswers(address, found)
      return found
    }

    /** Whether `id`, at the address of a printer whose id is known, is one nobody here knows, or the one the page shows. */
    const isAfresh = (id?: string) => !!target.id && !!id && (isOnPage(id) || !knownOther(id))

    /**
     * A connection made again to this one's own address during the press speaks for that address: once it says it is this
     * printer, or one nobody here knows, the address is no longer held as another's, and the stop goes over it (`connected`). Whatever goes wrong here costs nothing that would have been sent anyway.
     */
    const backOnSocket = (connection: object, said: Said | null) => {
      try {
        const address = target.apiUrl
        if (!said || over || done || !address || !elsewhere.has(address) || connection === openAtPress || connection === carrier) return
        if (leftBehind.has(connection) || connection !== Vue.$socket?.connection || isTransportApiUrl(address)) return
        if (!target.store || connectedPrinter(target.store)?.apiUrl !== address) return
        // Judged by what it says itself: what took the stop by another way holds nothing back here.
        if (sameId(said.id, target.id) || isAfresh(said.id)) notHeld(address)
      } catch (error) {
        console.error('Emergency stop: a connection made again could not be judged', error)
      }
    }
    /**
     * Whether an address where another printer answered may have the stop again: asked now, never by an earlier answer. Every
     * answer counts by itself. This printer, or one nobody here knows that has not taken it there yet, has it at once; another
     * printer saved here does not, nor silence. That is all it holds back, and only while the asking goes on.
     */
    const backThere = async (address: string, tookHere: ReadonlySet<string>): Promise<boolean> => {
      const found = await whoSince(address, Date.now()).catch((): Who => ({ who: 'unknown' }))
      if (over) return false
      const back = found.who === 'this' || (found.who === 'other' && isAfresh(found.id) && ![...tookHere].some(id => sameId(id, found.id)))
      if (back) notHeld(address)
      return back
    }

    /** After `show`: the notice's words for a printer that has a new identity. */
    const sayStranger = () => {
      stopState.newIdentity = !!other && stranger && !done
      stopState.setUpAfresh = stopState.newIdentity && strangerIsNamesake
      stopState.newName = stopState.newIdentity ? strangerName : ''
      stopState.newKnown = stopState.newIdentity && strangerKnown
    }

    /** How the notice names another printer that answered, by what it calls itself. */
    const calledInstead = (name: string | null) => name && stopName(name) !== (target.savedName ?? target.name) ? stopName(name) : 'another printer'
    /** A late notice names the card by its saved name, as where another printer answers during the press (`someoneElse`). */
    const nameAsSaved = () => { press.target = { ...press.target, name: target.savedName ?? target.name } }
    /** Heard after the press is over, with "Stopped" standing: another printer took the stop too. Words only. */
    const sayTookToo = (name: string | null) => {
      other = calledInstead(name)
      if (shown !== press) return
      nameAsSaved()
      show('stopped', press.target, other, null, false, sentTo())
      // The same words as for any other printer that took it (`someoneElse`).
      sayStranger()
    }

    /** What the notice says of the printer that took it, by its id and what it calls itself (`sayStranger`). Words only. */
    const judgeStranger = (name: string | null, id?: string) => {
      stranger = isAfresh(id)
      // A default name is no name of its own (`realName`): then nothing tells it from the one meant, and no other one is said.
      strangerName = stranger && name && stopName(name) !== NO_NAME && !!realName({ apiUrl, name }) ? stopName(name) : ''
      strangerKnown = stranger && !!id && knownOther(id)
      strangerIsNamesake = stranger && !strangerKnown && !!ownId && isNamesake(name)
      other = calledInstead(name)
    }

    /** Another printer took the stop at `address`: said at once, and loudly, unless the one meant has confirmed another way. */
    const someoneElse = (address: string, name: string | null, id?: string) => {
      judgeStranger(name, id)
      const meant = target.savedName ?? target.name
      elsewhere.add(address)
      if (target.id && !stranger) savedOtherAt.add(address)
      // What took the stop there was not this one: it settles nothing once a kept key's printer has stopped.
      heldWord = null
      // Try again is a new press, but what the address itself said still counts: the printer's own ways go at once, and the
      // address must first say it is this printer. With no id there is no other way: it goes to the address once more. So
      // it does where the id there is one nobody knows: that may be this printer, installed afresh.
      if (target.id) press.target = { ...press.target, name: meant, moved: stranger ? again.moved : true }
      // "Stopped" on the word of this very address does not stand, and is not said again.
      if (done) withdraw(address)
      if (shown === press && (!done || stands())) {
        show(done ? 'stopped' : 'failed', press.target, other, done ? null : 'elsewhere', !over, sentTo())
        sayStranger()
      }
      otherWays()
    }

    /**
     * For a printer saved without an id: whether the one that answers over a connection made during the press is it, by the
     * entry's own real name (KAN-14192). The old connection may have been gone for hours, and another printer have its address
     * by now. The one open at the press needs no such proof. What it calls itself is said where it is not.
     */
    const isByName = (said: Said): boolean => {
      const { apiUrl } = target
      const entry = ownEntry() ?? { apiUrl, name: target.savedName ?? target.name }
      if (sameName(entry, { apiUrl, name: said.name })) return true
      const name = stopName(said.name)
      if (shown === press) stopState.answersAs = name === NO_NAME ? '' : name
      return false
    }

    /** The socket that answered has said who it is. */
    const namedBySocket = (said: Said, address: string | undefined, apiUrl: string, meant: string, connection: object | null) => {
      if (said.id === meant && address && !ownId && connection !== openAtPress) return notConfirmedAt(address)
      if (said.id === meant) return confirmed(said.id, !!connection && connection === openAtPress, address)
      namedOther = address ?? 'The open connection'
      someoneElse(address ?? apiUrl, said.name, said.id)
    }

    /**
     * Not confirmed: said, unless the open socket may still confirm it in a moment (it has yet to answer, or to say who it
     * is). The notice at FAIL_AFTER_MS does not wait for that.
     */
    /**
     * Whether "sent to" the page's own address would claim more than is known: what left for it has had no answer and went
     * over no open connection, and, at a plain address, nobody was heard there (a secure name asks for the answer itself).
     * For words only: it is then "not confirmed", and what is sent, and when, is the same.
     */
    const sentUnheard = () => {
      // Somebody has said who is there: "<X> answers there" stays said with it.
      if (unproven !== target.apiUrl || (shown === press && (stopState.answersAs || stopState.stranger))) return false
      const there = tries.filter(t => t.address === unproven)
      return there.some(t => t.left) && !there.some(t => t.came || t.open || (!/^https:/i.test(unproven) && (t.met || !!t.told)))
    }
    const sayUnproven = () => {
      const socketMay = questions.size || (carrier && !carrierDone && carrier === Vue.$socket?.connection)
      if (!doubted.has(unproven) || notHis(unproven) || done || other || shown !== press || stopState.phase === 'idle') return
      if (socketMay && stopState.phase === 'sending') return
      show('failed', press.target, null, sentUnheard() ? verdict() : 'unproven', !over, sentTo())
    }

    /** Asked as the stop goes there, for this very stop: it is known by the time the stop is answered, and "Stopped" waits for nothing. */
    const askBeside = (address: string, attempt: StopAttempt) => {
      whoIsAt(address)
      // What is asked with this send says who it reached, also when its answer comes long after (`took`).
      whoSince(address, attempt.sentAt!)
        .then(found => { if (found.who !== 'unknown') attempt.told = found })
        .catch(error => { console.error('Emergency stop: who is at the address could not be kept for a send', error) })
    }

    /** What an answer from an address comes to, once it is known, or not, who gave it. `itself`: the address gave it, no connection. */
    const judge = (address: string, found: Who, itself = false) => {
      if (found.who === 'other') {
        // It took the stop itself and said who it is: no entry has to stop that one any more. What a connection took that has
        // not said who it is may have stopped another printer.
        if (itself && found.id) printerStopped(found.id, expiry(), press)
        return someoneElse(address, found.name, found.id)
      }
      if (done) return
      // With no id only its own key is one, which it had before the press.
      const id = ownId || kept.find(k => k.own && sameId(k.id, metAt))?.id
      if (found.who === 'this' && id) return confirmed(id, false, address)
      notConfirmedAt(address)
    }
    /** Not confirmed: the other ways go on, and it is said unless something confirms it in this press. */
    const notConfirmedAt = (address: string) => {
      unproven = address
      doubted.add(address)
      otherWays()
      sayUnproven()
    }

    /** A printer answered that it stopped. Over a way that goes by address, first: which printer? It may have `said` so there. */
    const took = async (address: string | undefined, { said, at, sentAt = 0, late, told }: StopAttempt, taken?: (id: string) => void): Promise<void> => {
      if (!address) return at && !ownId ? notConfirmedAt(at) : confirmed(ownId, false, at)
      unproven = address
      if (address === target.apiUrl) tookThere()
      // A late "stopped" is judged by what was asked with its own send, not by the address as it is by then: "this one"
      // is "Stopped" also where the address has gone silent since. Another printer named there still takes it back.
      const askedWith = late && !said ? told : undefined
      const anew = !said && !askedWith && askedBefore(address, sentAt)
      const question = said ? whoIsAt(address, said) : askedWith ? Promise.resolve(askedWith) : whoSince(address, sentAt)
      // An address that could not be told once holds the other ways up no more: it gets no entry in `questions`, so
      // nothing waits for it to answer a second time. Its answer is still judged below when it comes.
      if (!doubted.has(address) && !anew) questions.add(question)
      reword()
      const judged = question.then(found => {
        questions.delete(question)
        // Once the press is over, the second asked once more included, its answer may only take "Stopped" back.
        if (pressOver()) return lateWord(address, found)
        if (found.who === 'other' && found.id) taken?.(found.id)
        judge(address, found, true)
      })
      // Asked again for this stop alone: nor does this way's own next try wait for that.
      if (anew) judged.catch(error => { console.error('Emergency stop: an answer could not be judged', error) })
      else await judged
    }

    /**
     * The socket answered before it had said who it is: its word, or the address's, whichever comes first, within one
     * limit. Its own word still counts after that, for as long as the press is under way (`heard`). `since`: when the stop went
     * over it, which was after it opened.
     */
    const tookOnSocket = (connection: object, address: string, meant: string, since: number, earlier?: string) => {
      unproven = address
      const holds = !askedBefore(address, since)
      /** The address speaks for this connection only while that is open: after it was lost another printer may be there. */
      const still = () => connection === Vue.$socket?.connection && (connection as { readyState?: number }).readyState === PRINTER_SOCKET_OPEN
      owed.set(connection, { address, meant, earlier })
      const question = new Promise<Who | null>(resolve => {
        const unknown = { who: 'unknown' as const }
        let left = 2
        const silent = () => { if (!--left) resolve(unknown) }
        setTimeout(resolve, WHO_LIMIT_MS, unknown)
        whoSince(address, since).then(found => { if (found.who === 'unknown' || (found.who === 'this' && !still())) silent(); else resolve(found) }, silent)
        const asking: Promise<Said | undefined> = connection === Vue.$socket?.connection ? askWhoTheSocketIs(address) : Promise.resolve(undefined)
        asking.then(said => {
          if (!said) return silent()
          press.heard(connection, said)
          resolve(null)
        })
      })
      if (holds) questions.add(question)
      reword()
      question.then(found => {
        questions.delete(question)
        if (found) judge(address, found)
        else sayUnproven()
      })
    }

    /**
     * Whether the address must first prove itself, and its open socket has not said who it is either: one that has goes by its
     * word (`namesAnother`). Where the entry is gone only exactly this printer's id is that word.
     */
    const unproved = () => {
      const said = socketSaid.get(Vue.$socket?.connection ?? {})
      return !!target.moved && !(target.lost ? target.id && sameId(said?.id, target.id) : said)
    }
    /** Whether Control's own socket is this printer's. It may have moved to another one while the question was open. */
    const connected = () => {
      const now = target.store && connectedPrinter(target.store)
      if (!now || !(samePrinter(now, target) || (target.openAddress && now.apiUrl === target.apiUrl))) return null
      if (heldThere(now.apiUrl)) return null
      return now.apiUrl === target.apiUrl && (addressDone || unproved()) ? null : now
    }

    /** connected(), where damaged saved data must not stop a send: in doubt not this printer's socket, and the other ways go. */
    const connectedNow = () => {
      try { return connected() } catch (error) {
        console.error('Emergency stop: the open connection could not be checked', error)
        return null
      }
    }

    /** Whether another printer holds `address`, and this one has not named itself there as well in this press. */
    const notHis = (address: string | undefined) => !!address && elsewhere.has(address) && !twoNamed(address)
    /** What has left and may have reached this printer: what went to an address another printer holds did not. */
    const sends = () => tries.filter(t => t.left && !notHis(t.address))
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
      if (deniedThere) return 'denied'
      // Of the printers met before, too: "nothing was sent" is only said while it is true over every way.
      const taken = () => asksFirst && (alone || allEnded()) && !kept.some(k => k.sends.some(t => t.left)) && anotherLast()
      // Not while a way by its own key is still being made: it may get there yet.
      if (target.lost && !tries.some(t => t.left)) return taken() ? 'taken' : !allEnded() && tries.some(t => !t.address && !t.absent) ? 'unconfirmed' : 'withheld'
      // With no id a name only refuses "Stopped": what went to such an address is not confirmed, never "did not reach".
      if (learned?.stopped || (unproven && !sentUnheard() && (!notHis(unproven) || guessed.has(unproven)))) return 'unproven'
      // The printer met at its address before stopped. Whether that is this one, nobody has said.
      if (kept.some(k => hasStopped(k) && !k.otherThere)) return 'unsettled'
      const out = sends()
      const leftToGuessed = tries.some(t => t.left && !!t.address && guessed.has(t.address))
      // A stop that left to an address only a name claims, and is still in doubt there: never "did not take it" while it is.
      const guessedInDoubt = tries.some(t => t.left && !!t.address && guessed.has(t.address) && (!t.refused || t.unanswered))
      if (answered && !out.some(t => !t.refused || t.unanswered)) return allEnded() && !guessedInDoubt ? 'refused' : 'unconfirmed'
      // Never "did not reach" once an answer has come back from where this printer may be.
      const came = tries.some(t => t.came && !notHis(t.address))
      if (out.length || came || leftToGuessed) return 'unconfirmed'
      if (taken()) return 'taken'
      if (!allEnded()) return 'unconfirmed'
      return shut ? 'unreached' : 'unreachable'
    }
    const nothingLeft = () => !tries.some(t => t.left || t.came)
    /** A send, an answer, or news of who is at an address, can change what the notice says. */
    const reword = () => {
      if (shown !== press || stopState.phase !== 'failed' || stopState.why === 'elsewhere') return
      // A late send or silence cannot undo a final refusal. Who answered and where it went still count.
      const why = verdict()
      if (stopState.why !== 'refused' || why !== 'unconfirmed') stopState.why = why
      stopState.sentTo = sentTo()
      stopState.nothingSent = nothingLeft()
    }
    /** A try was answered, or left over an open connection or a way found since: "did NOT reach" is not true of this press. */
    let wayUsed = false
    const usedAWay = () => {
      // Heard once the press is over, it counts for this press's notice only as long as "Stopped" may be taken back.
      if (over && Date.now() > mayTakeBackUntil) return
      wayUsed = true
      if (shown !== press || !stopState.noWay) return
      // Words only, and called from inside the ways: nothing here may cost a send.
      try {
        stopState.noWay = false
        reword()
      } catch (error) { console.error('Emergency stop: the notice could not be updated', error) }
    }
    const noteSent = (attempt: typeof tries[number]) => {
      attempt.left = true
      if (attempt.open) usedAWay()
      // From here on "nothing was sent" is not true any more: the words are those for a stop on its way.
      deniedThere = false
      // A way that sends again after a refusal waits for an answer again.
      attempt.refused = false
      sayAlso()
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
      // `show` cleared it: a stop may have left to an address another printer holds, though the reason reads "did not reach".
      stopState.nothingSent = nothingLeft()
      resolve('failed')
    }
    const noteRefused = (attempt: typeof tries[number]) => {
      answered = true
      attempt.refused = true
      sayLast()
    }

    /**
     * "Stopped" was said by the word of `address`, and does not hold: the notice is put right at once. Whether it still said
     * so. `putAway`: also where the person has put it away by then, as they take the printer for stopped.
     */
    const takeBack = (address: string, putAway = false): boolean => {
      tookBack = true
      // A card that still says "Stopped" of it is put right too.
      for (const [key, marked] of stoppedCards) {
        if (!stopMarks.stopped[key] || !samePrinter(marked, target)) continue
        Vue.delete(stopMarks.stopped, key)
        Vue.set(stopMarks.failed, key, marked)
      }
      if (!shown || !samePrinter(shown.target, target) || !(stopState.phase === 'stopped' || (putAway && stopState.phase === 'idle'))) return false
      unproven = address
      show('failed', shown.target, null, 'unproven', false, hostOf(address))
      return true
    }
    /** A name that came after "Stopped" was said, and is another saved printer's. */
    const namedLate = (connection: object, apiUrl: string) => {
      const another = namesAnother(connection, apiUrl)
      if (!(another || mixed(apiUrl)) || !takeBack(apiUrl) || !another) return
      leaveSocket(connection, apiUrl)
      stopState.socketOther = true
    }

    /**
     * With no id, the answer of the connection that was open at the press is the proof, also where it cannot say who it
     * is. A question still open on it gets a moment first: another saved printer's name means not confirmed.
     */
    const provenByAnswer = (connection: object, apiUrl: string, since: number, earlier: string | undefined) => {
      const finish = () => {
        if (done || over) return
        const said = socketSaid.get(connection)
        namedThere(apiUrl, said?.id)
        noteSaid(apiUrl, said?.id, said?.name ?? socketCalled.get(connection))
        if (said) printerStopped(said.id, expiry(), press)
        if (namesAnother(connection, apiUrl)) {
          leaveSocket(connection, apiUrl)
          unproven = apiUrl
          return judge(apiUrl, { who: 'unknown' })
        }
        // Only what was seen earlier differs: something changed there, no more is known. Not confirmed.
        if (said && earlier && said.id !== earlier) {
          unproven = apiUrl
          return judge(apiUrl, { who: 'unknown' })
        }
        if (said) return confirmed(said.id, true, apiUrl)
        // It has not said who it is, and a printer tried by a kept key has not answered: it is asked first.
        if (kept.some(unheard)) {
          heldWord = { at: apiUrl }
          return tookOnSocket(connection, apiUrl, '', since, earlier)
        }
        const turn = ++events
        unnamed.set(connection, () => {
          const late = socketSaid.get(connection)
          if (late) printerStopped(late.id, expiry(), press, turn)
          namedLate(connection, apiUrl)
        })
        confirmed(undefined, false, apiUrl)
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
      const since = Date.now()
      // Its time is that of this send, open or not: the question asked with it goes by it. It is counted only when noted as sent.
      const attempt: typeof tries[number] = { address, open: isOpen, sentAt: since }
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
        namedThere(apiUrl, said?.id)
        // Whatever it comes to for this press: that printer has stopped, by its own word.
        if (said) printerStopped(said.id, expiry(), press)
        if (address) noteSaid(address, said?.id, said?.name ?? (connection && socketCalled.get(connection)))
        Object.assign(attempt, { came: true })
        usedAWay()
        const own = idText(ownId) || undefined
        // With no id, what the address said earlier may only refuse the word: it never confirms, and never holds a stop.
        const meant = own ?? firstThere(apiUrl)
        // Asked again here: it may have named another printer between the send and this answer. Nothing is confirmed by
        // such a socket. It is left, and the other ways go on.
        if (connection && namesAnother(connection, apiUrl)) {
          leaveSocket(connection, apiUrl)
          // With no id it is another saved printer that it named (`namesAnother`): the notice says a different printer is
          // there (`leaveSocket`), whatever was seen earlier, and the address is judged by its own answer.
          if (said && own && said.id !== own) return namedBySocket(said, address, apiUrl, own, connection)
          unproven = address ?? apiUrl
          return judge(unproven, { who: 'unknown' })
        }
        if (said && meant && said.id !== meant) {
          if (own) return namedBySocket(said, address, apiUrl, own, connection)
          unproven = address ?? apiUrl
          return judge(unproven, { who: 'unknown' })
        }
        // A managed connection reaches the printer by its own key.
        if (!address || said) {
          if (address && !own && said && connection !== openAtPress && !isByName(said)) {
            unproven = address
            return judge(address, { who: 'unknown' })
          }
          // That of the one that was only heard at the address is its own word, and none about this one (KAN-14344).
          if (!address && !said && target.heard && learned) {
            printerStopped(learned.id, expiry(), press)
            return learnedStopped(learned)
          }
          socketStopped = !address
          return confirmed(said?.id ?? (address ? undefined : ownId), !!said && !!connection && connection === openAtPress, address)
        }
        // With no id, the connection open at the press proves by its answer; one made since may be another printer's.
        if (!own && !!connection && connection === openAtPress) return provenByAnswer(connection, apiUrl, since, meant)
        tookOnSocket(connection ?? {}, address, own ?? '', since, own ? undefined : meant)
      }, error => {
        // A refusal is an answer; anything else leaves this send in doubt.
        if (requestRefused(error)) Object.assign(attempt, { refused: true })
        reword()
        otherWays()
      })
      if (address) askBeside(address, attempt)
    }

    /** Who said it is at `address` on a connection of the stop's own, before that sends: whether it is another printer. */
    const heardAt = (attempt: StopAttempt, address: string | undefined, said: StopSaid): boolean => {
      if (!address) return false
      attempt.said = said
      noteSeen(said.id, address)
      namedThere(address, said.id)
      noteSaid(address, said.id, said.name)
      whoIsAt(address, said).catch(() => {})
      if (!isAnother(said.id, address)) return false
      noteAnotherThere(address, said.id)
      // Of an address that is asked first, or that took the stop as another printer, the notice has words of its own.
      if (!target.moved && !other) sayOther(said.name, said.id)
      return true
    }

    /**
     * The id that was only heard at the address, before the press or during it, and all that goes to that printer by it. It gets the
     * stop, and stops: that is its own word about itself, and none about the printer this press is for (KAN-14331, KAN-14344).
     */
    let learned: { id: string, ways: AbortController, stopped?: boolean } | null = target.heard && target.id ? { id: target.id, ways: new AbortController() } : null
    /** It has stopped, by this press or another one: nothing more goes to it, and it is said beside what is known of this one. */
    const learnedStopped = (one: NonNullable<typeof learned>) => {
      const { id, ways } = one
      if (one.stopped) return
      one.stopped = true
      ways.abort(expiry())
      if (shown !== press || done || other || stopState.phase === 'idle') return
      // The name must never cost the notice, nor the notice the stop.
      try { stopState.learnedStopped = calledElse(routes?.nameOf?.(id)) } catch { stopState.learnedStopped = '' }
      show('failed', press.target, null, 'unproven', !over, sentTo())
    }

    /** `key`: the kept key this way goes by, when it is not the target's own. `late`: it goes by an id that was only heard. */
    const go = async (way: StopWay, key?: KeptKey, late?: typeof learned) => {
      let wait = RETRY_MS
      // A way's first send is never held, nor taken away by what was heard since the press.
      let first = true
      /** Its sends still waiting for an answer, beside the ones after them. */
      const flying = new Map<Promise<unknown>, { attempt: StopAttempt, stop: AbortController | null, dropped: boolean }>()
      /** This way tries no more; it is counted once nothing it sent is still waiting for its answer. */
      let tryingNoMore = false
      let counted = false
      /** An answer that came late ended this way: the loop stops at its next turn. */
      let endedLate = false
      const count = () => {
        if (counted || !tryingNoMore || flying.size) return
        counted = true
        pending--
        if (done && !over && !silentNow().length) return conclude(stoppedId)
        sayLast()
      }
      /** This way will not try again. */
      const ended = () => {
        tryingNoMore = true
        count()
      }
      /** This way's own tries. */
      const mine: StopAttempt[] = []
      const line = late ? late.ways : key ? keyWays.get(key) ?? new AbortController() : ownWays
      if (key) keyWays.set(key, line)
      const signalFor = (attempt: StopAttempt) => {
        if (!key || !unnamedGuess(key)) return line.signal
        const single = new AbortController()
        guessSends.set(attempt, single)
        if (line.signal.aborted) single.abort(line.signal.reason)
        line.signal.addEventListener('abort', () => single.abort(line.signal.reason), { once: true })
        return single.signal
      }
      /** The guess it goes by holds no longer. */
      const rest = (guess: KeptKey) => {
        drop(guess)
        dropped.get(guess)?.push(way)
        ended()
      }
      /** Still to be tried though this one has stopped: it is another printer's key. */
      const tried = () => !!key && !sameId(key.id, stoppedId)
      let goes = true
      if (key && !unnamedGuess(key)) {
        // In doubt it goes.
        try { goes = await mayGoBy(key) } catch (error) { console.error('Emergency stop: a kept key could not be checked', error) }
      }
      if (!goes) return ended()
      // A kept key's own way asks there for that key's printer: another one than the target being there is no end of it.
      const goneFromThere = () => !key && !!way.address && elsewhere.has(way.address)
      // With an id, another printer there ends no request way to its own address: that is asked again before each try for the
      // rest of the press, and sent to the moment it may be (`backThere`). Its own connection there is one a press.
      const asksOn = !key && !way.line && !!way.address && way.address === target.apiUrl && !!target.id
      /** One nobody here knows refused this way's stop there: it is asked first, as after another printer. This way's own, never shared. */
      let refusedThere = false
      /** Who took or refused this way's own stop there, nobody here knows, and is this way's alone: no second one by it. */
      const tookHere = new Set<string>()
      /** What one send's answer comes to, by that send's own state: true where this way tries no more. */
      const judged = async (answer: StopAnswer, attempt: StopAttempt): Promise<boolean> => {
        if (answer !== 'lost') {
          attempt.came = true
          usedAWay()
        }
        if (attempt.last && answer === 'lost') return true
        if (key && (answer === 'stopped' || answer === 'refused')) {
          // That printer's word, about itself: this one has stopped only if it is the one at the address. It is not sent again.
          if (answer === 'refused') {
            // It ends this way and no other.
            for (const t of mine) t.closed = true
            refusedBy(key, attempt)
            sayAlso()
            return true
          }
          attempt.stopped = true
          noteSent(attempt)
          printerStopped(key.id, expiry(), press)
          if (done) conclude(stoppedId)
          else if (heldWord && heldStands()) conclude(heldWord.by, false, heldWord.at)
          // Whether it is the one at the address, for the words. Kept from earlier, its key never proves this one stopped.
          else await askKept(target.apiUrl)
          return true
        }
        if (answer === 'stopped' && late) {
          printerStopped(late.id, expiry(), press)
          learnedStopped(late)
          return true
        }
        if (answer === 'stopped') {
          await took(way.address, attempt, id => { if (asksOn && isAfresh(id)) tookHere.add(id) })
          // Not known who took it: asked, and sent, again, so that proof can still come in this press.
          if (done || over || !way.address || attempt.last || (elsewhere.has(way.address) && !asksOn)) return true
        }
        // Its answer to this caller: asking the same way again does not change it.
        if (answer === 'refused') {
          // Another printer at that address refusing says nothing about this one.
          const found = way.address ? await whoIsAt(way.address, attempt.said) : null
          const byOther = found?.who === 'other'
          if (!byOther) noteRefused(attempt)
          // One nobody here knows has refused it there: it gets no second one by this way in this press, and the address is
          // asked on for this one, as after a refusal of a printer saved here (`backThere`). Only this way holds that: the
          // stop's own connection and the page's go by their own rules, so `elsewhere` is not touched.
          if (asksOn && found?.who === 'other' && !!found.id && isAfresh(found.id)) {
            tookHere.add(found.id)
            refusedThere = true
          }
          // Nobody has named itself there: nothing more is sent by this way until somebody does, and the address is asked on.
          if (asksOn && found?.who === 'unknown') refusedThere = true
          // Where it is another printer, the address is asked on for this one, as after any other answer of it. Where it is
          // this one, its answer stands for the press.
          if (found?.who === 'this' || over || !asksOn || !(elsewhere.has(way.address!) || refusedThere)) return true
        }
        // It answered, so nobody may say that nothing got there.
        if (answer === 'error' && !attempt.left) noteSent(attempt)
        if (attempt.last) return true
        return false
      }
      // eslint-disable-next-line no-unmodified-loop-condition -- `asksOn` is meant to stay: it is what this way is
      while (!abort.signal.aborted && (first || asksOn || !goneFromThere())) {
        // Over, though not yet expired (the socket is having its moment): nothing more is sent. A way's first send is not
        // taken away by that, unless it goes by another printer's key: that one had to be looked at first.
        if (over && (!first || key)) return
        if (endedLate) return ended()
        // What it is for has stopped: only what goes by a kept key still has an answer to get.
        if ((done && !tried()) || late?.stopped) return ended()
        // Its first send there is not taken away by another press.
        if (addressDone && !first && !!way.address && way.address === target.apiUrl) return ended()
        if (!first && asksOn && (goneFromThere() || refusedThere)) {
          const back = await backThere(way.address!, tookHere)
          if (over) return
          if (done && !tried()) return ended()
          if (!back) {
            await new Promise(resolve => setTimeout(resolve, wait))
            wait = Math.min(MAX_RETRY_MS, wait * 2)
            continue
          }
          refusedThere = false
        }
        if (key) review(key)
        if (key && dropped.has(key)) return rest(key)
        if (key && (finished(key) || heldBack(key) || saidNo(target, key, mark))) return ended()
        if (key && unnamedGuess(key)) {
          const holds = await guessHolds(key)
          if (over) return
          if (unnamedGuess(key) && (!holds || dropped.has(key))) return rest(key)
          if ((done && !tried()) || finished(key)) return ended()
        }
        // Asked before it is sent, at most a moment: the plain stop would reach a printer the person said it is not.
        if (way.address && denied.length && !way.line) {
          // One that cannot be asked gets it: only an answer holds it back.
          const found = await whoIsAt(way.address).catch((): Who => ({ who: 'unknown' }))
          if (over || abort.signal.aborted) return
          if (found.who === 'other') {
            deniedThere = !tries.some(t => t.left)
            if (deniedThere) {
              if (shown === press && stopState.phase !== 'idle') {
                // Another way may still send: only `sayLast` says that the press is over.
                show('failed', press.target, null, 'denied', true)
                stopState.nothingSent = nothingLeft()
              }
              resolve('failed')
            }
            return ended()
          }
          if ((done && !tried()) || (key && finished(key))) return ended()
          if (key && !stillHolds(key)) return rest(key)
        }
        // Never more than a few waiting at once, and the next try never waits: it takes the place of the oldest that has
        // left, which is ended. That one got no answer; what it answers later is judged by nothing. One still on its way
        // out (a grant not given yet, say) is never ended: where none has left, the new one goes beside them.
        if (flying.size >= AT_ONCE_PER_WAY) {
          const gone = [...flying].find(([, held]) => held.attempt.left)
          if (gone) {
            const [oldest, held] = gone
            held.dropped = true
            held.attempt.unanswered = true
            flying.delete(oldest)
            held.stop?.abort(new RequestExpired())
          }
        }
        first = false
        const attempt: StopAttempt = { address: way.address, sentAt: Date.now() }
        tries.push(attempt)
        if (key) {
          mine.push(attempt)
          key.sends.push(attempt)
          remember(mark, key)
        }
        const report: StopReport = {
          sent: () => {
            // The stop's own connection says so only once it is open; a held one was open already.
            if (way.line || way.open) attempt.open = true
            noteSent(attempt)
            // A way by the printer's key says so once it is connected. One to an address may be a way that has appeared.
            // One that only asks who is there before it sends has had no answer by this.
            if ((!way.address && !way.asksItself) || (stopState.noWay && !stopHasNoWay(pressed))) usedAWay()
          },
          needless: () => over || (done && !tried()) || !!late?.stopped || (!!key && (finished(key) || !stillHolds(key))),
          shut: () => { shut = true },
          absent: () => { attempt.absent = true },
          // One that has sent is no absent way: its stop may have arrived.
          over: () => { attempt.absent = !attempt.left; attempt.last = true },
          heard: said => {
            // In doubt it is not another printer, and it gets the stop.
            try { return heardAt(attempt, way.address, said) } catch (error) {
              console.error('Emergency stop: who is at the address could not be judged', error)
              return false
            }
          },
          named: (address, id, name) => {
            // A way that asked at an address is never taken for one by the printer's own key, whatever it says after.
            attempt.at ??= address
            if (id || name) {
              attempt.met = true
              usedAWay()
            }
            noteSaid(address, id, name)
          },
          another: (address, said) => {
            Object.assign(attempt, { came: true, last: true })
            usedAWay()
            judge(address, { who: 'other', ...said }, true)
          },
          doubted: twoNamed,
          from: address => { attempt.at = address },
          gone: () => (!key && !!way.address && heldThere(way.address)) || (addressDone && way.address === target.apiUrl),
          refused: () => key ? refusedBy(key, attempt) : noteRefused(attempt),
          unanswered: () => { attempt.unanswered = true; reword() },
          unsure: at => {
            // At another address of a kept key's printer: no word of this one, and it is tried again.
            if (key) return
            attempt.met = true
            usedAWay()
            unproven = at
            judge(at, { who: 'unknown' })
          }
        }
        // Each way by itself: whatever one throws, it costs no other its stop.
        let sending: Promise<StopAnswer>
        const stop = way.line || !(way.address || way.open || way.asksItself) ? null : new AbortController()
        try {
          const base = signalFor(attempt)
          // Each send that may wait beside the next has its own end, so that the oldest can be ended alone.
          if (stop) {
            if (base.aborted) stop.abort(base.reason)
            else base.addEventListener('abort', () => stop.abort(base.reason), { once: true })
          }
          sending = way.send(stop?.signal ?? base, report).catch((): StopAnswer => 'lost')
          if (way.address && !way.line) askBeside(way.address, attempt)
        } catch (error) {
          console.error('Emergency stop: a way could not send', error)
          sending = Promise.resolve('lost')
        }
        // At an address, or over a connection that is open already, a send with no answer within ANSWER_WITHIN_MS holds back
        // none after it: its answer still counts when it comes, by its own send (`judged`). The stop's own connection has one
        // send a press, and a fresh dial by a key goes one at a time with its own limits for the press: both are waited for.
        // No next try waits for who is there: the question asked with a send has had its 1.5 s before the try after it is due.
        const beside = !way.line && (!!way.address || !!way.open || !!way.asksItself)
        const answer = beside ? await within(sending) : await sending
        if (answer === null) {
          const held = { attempt, stop, dropped: false }
          const waiting = sending.then(async came => {
            // One that was ended for a newer try is judged by nothing.
            if (held.dropped || counted) return
            // Once the press is over, the second asked once more included, a late "stopped" may only take "Stopped" back, by
            // the answer already asked there; nothing is asked or sent for it.
            if (pressOver()) {
              if (came !== 'lost') {
                held.attempt.came = true
                usedAWay()
              }
              const shared = way.address ? asked.get(way.address)?.answer : undefined
              try {
                if (came === 'stopped' && shared) lateWord(way.address!, await shared)
              } catch (error) { console.error('Emergency stop: a late answer could not be judged', error) }
              return
            }
            try {
              attempt.late = true
              if (await judged(came, attempt)) endedLate = true
            } catch (error) { console.error('Emergency stop: a late answer could not be judged', error) }
          }).finally(() => {
            flying.delete(waiting)
            // The loop ends the way at its next turn (`endedLate`); where it has ended already, it is counted now.
            if (!over) count()
          })
          flying.set(waiting, held)
        } else if (await judged(answer, attempt)) return ended()
        await new Promise(resolve => setTimeout(resolve, wait))
        while (holding() && live.has(press)) await Promise.race([...questions, new Promise(resolve => setTimeout(resolve, holdUntil - Date.now()))])
        wait = Math.min(MAX_RETRY_MS, wait * 2)
      }
      // Another printer has its address now, and this way does not ask on: nothing more goes this way.
      ended()
    }

    const otherWays = () => {
      if (othersOut || over) return
      othersOut = true
      // A reconnect waiting out its backoff goes now.
      try {
        if (!done && !left && connectedNow()) Vue.$socket?.retryNow?.()
      } catch (error) {
        console.error('Emergency stop: the connection could not be retried', error)
      }
      const ways: Array<{ way: StopWay, key?: KeptKey }> = []
      /** `key` alone where it is not the target's own: the ways by it, and nothing to the address again. */
      const add = (from: StopTarget, key: KeptKey | undefined, all: boolean) => {
        try {
          for (const way of routes?.ways(from) ?? []) if (all || way.also) ways.push({ way, key: way.also ? key : undefined })
        } catch (error) { console.error('Emergency stop: the ways could not be read', error) }
      }
      const own = kept.find(k => sameId(k.id, target.alsoBy))
      add(target, own, true)
      try {
        for (const way of target.extra?.() ?? []) ways.push({ way })
      } catch (error) { console.error('Emergency stop: the caller\'s ways could not be read', error) }
      for (const k of kept) if (k !== own) add({ ...target, id: null, alsoBy: k.id }, k, false)
      pending = ways.length
      alone = !!ways.length && ways.every(({ way }) => way.maybe) && (left || !connectedNow())
      for (const { way, key } of ways) go(way, key, key || way.address ? null : learned)
      sayLast()
    }

    let idKnown = !!target.id
    /**
     * The id was learned while the press lasts: the ways it opens go out then, beside the address, which has the stop
     * already. Each goes by that printer's own key, or asks first.
     */
    const onceLearned = () => {
      if (idKnown || !othersOut || over || done) return
      try {
        const id = target.lateId?.()
        if (!id) return
        idKnown = true
        learned = { id, ways: new AbortController() }
        const more = (routes?.ways({ ...target, id }) ?? []).filter(way => way.address !== target.apiUrl)
        pending += more.length
        for (const way of more) go(way, undefined, learned)
      } catch (error) {
        console.error('Emergency stop: the ways of an id learned late could not be read', error)
      }
    }

    const fail = (trying: boolean) => {
      // Read and put away already: giving up on it is no news.
      if (done || shown !== press || stopState.phase === 'idle' || (!trying && stopState.phase !== 'failed')) return
      show('failed', press.target, other, other ? 'elsewhere' : verdict(), trying, sentTo())
      stopState.nothingSent = nothingLeft()
      sayStranger()
    }

    live.add(press)
    shown = press
    // Nothing here may stop the sends below.
    try {
      stopState.socketOther = false
      stopState.there = ''
      stopState.alsoSent = null
      stopState.silentOther = false
      stopState.mayDeny = false
      stopState.answersAs = ''
      stopState.stranger = false
      stopState.savedThere = false
      stopState.learnedStopped = null
      stopState.offline = !connectedNow() || Vue.$socket?.connection?.readyState !== PRINTER_SOCKET_OPEN
      if (asksFirst) stopState.there = routes?.nameLastAt?.(apiUrl) ?? ''
    } catch (error) {
      console.error('Emergency stop: the notice could not be updated', error)
    }
    stopState.noWay = false
    show('sending', again, null, null, true)
    sayAlso()

    // The socket came back while the press was waiting: it goes there too, once a connection.
    const look = setInterval(() => {
      onceLearned()
      const connection = Vue.$socket?.connection
      if (done || holding() || !connection || connection === carrier || leftBehind.has(connection) || connection.readyState !== PRINTER_SOCKET_OPEN) return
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
    // For words only, and so only now that the first sends have gone.
    if (shown === press && !wayUsed && stopState.phase !== 'stopped') stopState.noWay = stopHasNoWay(pressed)
  })
}

/** The notice's Try again: a new press for the same printer. It does not wait for the last one, and does not ask again. */
export function tryStopAgain (target = stopShown()): Promise<StopOutcome> | null {
  if (!target) return null
  const before = shown?.target
  const said = stopState.alsoSent
  // Sent first: nothing worked out for the notice may cost the stop.
  const outcome = sendStop(target)
  try {
    // What the press before may have stopped as well is still so.
    if (said && before && target.entry === before.entry && samePrinter(target, before)) stopState.alsoSent = said
  } catch (error) {
    console.error('Emergency stop: the notice could not be carried over', error)
  }
  return outcome
}

/** The line beside the stop can qualify its wording without importing the network search into each menu. */
export function stopListPending (): boolean {
  return !!routes?.listPending?.()
}

/**
 * Whether nothing from this page can reach `target`, by what is known this moment (KAN-14730). In doubt it can.
 * `early`: only for the line beside the stop, which need not wait for this network's list (KAN-15010). A press never asks so.
 */
export function stopHasNoWay (target: StopTarget, early = false): boolean {
  // Words must never cost a stop: whatever goes wrong here is doubt.
  try {
    const open = target.store && Vue.$socket?.connection?.readyState === PRINTER_SOCKET_OPEN ? connectedPrinter(target.store) : null
    return !(open && samePrinter(open, target)) && !!routes?.noWay?.(target, early)
  } catch (error) {
    console.error('Emergency stop: the ways could not be judged', error)
    return false
  }
}

/** Whether the notice on show is of `target`'s printer. */
export function noticeShowsFor (target: StopTarget): boolean {
  // Both are read so that a screen that asks is told when the notice changes.
  const { phase, printerName } = stopState
  return phase !== 'idle' && !!printerName && !!shown && samePrinter(shown.target, target)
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
  try { noteStopPressed() } catch (error) { console.error('Emergency stop: a waiting install could not be ended', error) }
  shown = null
  stopState.printerName = printer || NO_NAME
  stopState.trying = false
  // What was found out about another press's printer is not said of this one.
  stopState.socketOther = false
  stopState.there = ''
  stopState.newIdentity = false
  stopState.alsoSent = null
  stopState.silentOther = false
  stopState.mayDeny = false
  stopState.answersAs = ''
  stopState.stranger = false
  stopState.savedThere = false
  stopState.learnedStopped = null
  stopState.noWay = false
  stopState.why = 'unsent'
  stopState.phase = 'failed'
}

/** The notice's "The other one isn't my printer", about the one that has not answered. */
export function stopNotMine () {
  shown?.deny()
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
