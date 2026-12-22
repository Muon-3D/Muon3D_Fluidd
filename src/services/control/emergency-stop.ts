/**
 * The one way an emergency stop is pressed in Control (KAN-12607): the toolbar, the key, the palette, a typed M112, the
 * file editor, the printer's framed screen and the no-access screen all end in `sendStop`.
 *
 * A press ends in one of three ways the person can see (StopNotice.vue), and never in silence:
 * - stopped: the printer itself answered that it stopped;
 * - sending: on its way, for at most FAIL_AFTER_MS;
 * - failed: said loudly, with what to do now and a Try again that sends at once.
 *
 * The open socket carries it, in the same tick as the press. When the socket is down, answers with an error, or says
 * nothing for OTHER_WAYS_AFTER_MS, every other way there is goes out at once (stop-ways.ts) and the first answer wins.
 * A press is cancelled at CANCEL_AFTER_MS: a stop must never land minutes later, in the next print.
 *
 * There is no role, route or setting check here, and there must not be: the printer decides (KAN-12440).
 */
import Vue from 'vue'
import { SocketActions } from '@/api/socketActions'
import { noteEmergencyStop } from '@/services/recovery/estop'
import { PRINTER_SOCKET_OPEN, RequestExpired } from '@/services/managed-transport/types'
import { shownPrinterName } from '@/util/printer-name'

/** How long the socket may keep a stop to itself before the other ways are tried beside it. */
export const OTHER_WAYS_AFTER_MS = 500
/** With no answer by now the person is told, loudly, that the stop did not reach the printer. */
export const FAIL_AFTER_MS = 2000
/** What is still under way then gets until now. After this nothing of the press is ever sent. */
export const CANCEL_AFTER_MS = 6000
/** Between two tries of one way: doubling from the first to the last, so a press never hammers the Muon3D service. */
const RETRY_MS = 300
const MAX_RETRY_MS = 1200
/** How often a press looks for a socket that came back. */
const SOCKET_LOOK_MS = 100

/**
 * What one try came to. `stopped` only on the printer's own word. `refused`: it answered, and will not do it for this
 * caller. `error`: it answered, but could not do it now. `lost`: no answer.
 */
export type StopAnswer = 'stopped' | 'refused' | 'error' | 'lost'

/** One way to the printer besides the open socket. It must send nothing once `signal` has aborted. */
export type StopWay = (signal: AbortSignal) => Promise<StopAnswer>

interface StoreLike {
  state: { config?: { apiUrl?: string, uiSettings?: { general?: { confirmOnEstop?: boolean } } }, socket?: { stalled?: boolean } };
  getters?: Record<string, any>;
}

/** Which printer a stop is for. Fixed when it is pressed, before any question, so it can only ever stop that one. */
export interface StopTarget {
  /** Its EndpointId, when Control knows it. */
  id: string | null;
  /** The address Control has it open at. */
  apiUrl: string;
  name: string;
  /** Null for a printer Control does not have open (the no-access screen). */
  store: StoreLike | null;
}

export interface StopRoutes {
  /** The open printer's id on a managed route (Bluetooth, Muon3D), where the address names no printer. */
  managedId: () => string | null;
  ways: (target: StopTarget) => StopWay[];
}

let routes: StopRoutes | null = null

/** App.vue hands in the other ways (stop-ways.ts). Not imported here: this file is under every component's mixin. */
export function useStopRoutes (other: StopRoutes | null) {
  routes = other
}

export type StopFailure = 'unreachable' | 'unconfirmed' | 'refused'

/** What StopNotice shows. */
export const stopState = Vue.observable({
  phase: 'idle' as 'idle' | 'sending' | 'stopped' | 'failed',
  printerName: '',
  /** Failed, and what was already under way may still get there, until CANCEL_AFTER_MS. */
  trying: false,
  why: null as StopFailure | null
})

export type StopOutcome = 'stopped' | 'failed'

interface Press {
  target: StopTarget;
  /** The printer has stopped, by this press or another one: nothing more of this one is sent. */
  stopped: () => void;
}

const live = new Set<Press>()
/** The press the notice is about: the last one. */
let shown: Press | null = null

export function openPrinter (store: StoreLike): StopTarget {
  const endpointId = store.getters?.['config/getCurrentInstance']?.endpointId as string | undefined
  return {
    id: routes?.managedId() ?? endpointId ?? null,
    apiUrl: store.state.config?.apiUrl ?? '',
    name: shownPrinterName((store.getters?.['config/getDisplayName'] as string | undefined) ?? '') || 'the printer',
    store
  }
}

/** The same printer by its id, whatever route it is on now; by its address when an id is not known. */
function samePrinter (a: StopTarget, b: StopTarget): boolean {
  if (a.id && b.id) return a.id.toLowerCase() === b.id.toLowerCase()
  return a.apiUrl === b.apiUrl
}

/** Whether Control's own socket is this printer's. It may have moved to another printer while the question was open. */
function isOpen (target: StopTarget): boolean {
  return !!target.store && samePrinter(openPrinter(target.store), target)
}

function show (phase: 'sending' | 'stopped' | 'failed', target: StopTarget, why: StopFailure | null = null, trying = false) {
  stopState.phase = phase
  stopState.printerName = target.name
  stopState.why = why
  stopState.trying = trying
}

/** Sends the stop to `target` now. Resolves once it is confirmed, or once the person has been told it failed. */
export function sendStop (target: StopTarget): Promise<StopOutcome> {
  return new Promise(resolve => {
    const abort = new AbortController()
    let over = false
    let othersOut = false
    /** The printer answered some way, and did not stop. */
    let answered = false
    /** The connection that last took the stop, and when. */
    let carrier: unknown = null
    let carriedAt = 0

    const end = (reason?: Error) => {
      if (over) return
      over = true
      live.delete(press)
      clearInterval(look)
      for (const timer of timers) clearTimeout(timer)
      abort.abort(reason)
    }

    const press: Press = {
      target,
      stopped: () => {
        end()
        if (shown === press) show('stopped', target)
        resolve('stopped')
      }
    }

    /** The printer's own word. It also settles every other press for it, so no straggler is sent after a restart. */
    const confirmed = () => {
      for (const other of [...live]) if (other !== press && samePrinter(other.target, target)) other.stopped()
      press.stopped()
    }

    const overSocket = () => {
      const connection = Vue.$socket?.connection ?? null
      if (connection?.readyState === PRINTER_SOCKET_OPEN) {
        carrier = connection
        carriedAt = Date.now()
      }
      Promise.resolve(SocketActions.printerEmergencyStop())
        .then(answer => { if (answer === undefined) otherWays(); else confirmed() }, otherWays)
    }

    const go = async (way: StopWay) => {
      let wait = RETRY_MS
      while (!abort.signal.aborted) {
        const answer = await way(abort.signal).catch((): StopAnswer => 'lost')
        if (answer === 'stopped') return confirmed()
        if (answer !== 'lost') answered = true
        // Its answer to this caller: asking the same way again does not change it.
        if (answer === 'refused') return
        await new Promise(resolve => setTimeout(resolve, wait))
        wait = Math.min(MAX_RETRY_MS, wait * 2)
      }
    }

    const otherWays = () => {
      if (othersOut || over) return
      othersOut = true
      // A reconnect waiting out its backoff goes now.
      if (isOpen(target)) Vue.$socket?.retryNow?.()
      for (const way of routes?.ways(target) ?? []) go(way)
    }

    const fail = (trying: boolean) => {
      // Read and put away already: giving up on it is no news.
      if (shown !== press || (!trying && stopState.phase !== 'failed')) return
      show('failed', target, answered ? 'refused' : carrier ? 'unconfirmed' : 'unreachable', trying)
    }

    live.add(press)
    shown = press
    show('sending', target, null, true)

    // The socket came back while the press was waiting: it goes there too, once a connection.
    const look = setInterval(() => {
      const connection = Vue.$socket?.connection
      if (connection && connection !== carrier && connection.readyState === PRINTER_SOCKET_OPEN && isOpen(target)) overSocket()
    }, SOCKET_LOOK_MS)
    const timers = [
      setTimeout(otherWays, target.store?.state.socket?.stalled ? 0 : OTHER_WAYS_AFTER_MS),
      setTimeout(() => { fail(true); resolve('failed') }, FAIL_AFTER_MS),
      setTimeout(() => {
        end(new RequestExpired())
        fail(false)
        // It took the stop and nothing at all has come back on it since: a dead path. Let go of it, so that the stop is
        // not delivered when the path returns.
        if (carrier && carrier === Vue.$socket?.connection) Vue.$socket.replaceIfSilentSince?.(carriedAt)
      }, CANCEL_AFTER_MS)
    ]

    if (isOpen(target)) {
      noteEmergencyStop()
      overSocket()
    } else {
      otherWays()
    }
  })
}

/** The notice's Try again: a new press for the same printer. It does not wait for the last one, and does not ask again. */
export function tryStopAgain (): Promise<StopOutcome> | null {
  return shown ? sendStop(shown.target) : null
}

/** Puts the notice away. It does not touch what is still under way, which speaks up again if the printer confirms it. */
export function dismissStop () {
  stopState.phase = 'idle'
}

interface StopPage {
  $store: StoreLike;
  $confirm: (message: string, options?: { title?: string, buttonTrueText?: string, buttonFalseText?: string, danger?: boolean }) => Promise<boolean>;
}

/**
 * A press of any stop button: asks first only when this person turned that on, then sends. What happens to the connection
 * while the question is open changes nothing: a yes is always sent.
 */
export async function emergencyStop (page: StopPage, target: StopTarget = openPrinter(page.$store)): Promise<StopOutcome | 'kept'> {
  if (page.$store?.state.config?.uiSettings?.general?.confirmOnEstop) {
    const sure = await page.$confirm(
      'Everything stops at once: the print, the heaters and the motors. The printer then has to restart before it can do anything else.',
      { title: 'Stop the printer now?', buttonTrueText: 'Stop now', buttonFalseText: 'Keep going', danger: true }
    )
    if (!sure) return 'kept'
  }
  return sendStop(target)
}
