/**
 * Every way an emergency stop can reach a printer besides Control's open socket (KAN-12607), for emergency-stop.ts, which
 * sends it over all of them at once and takes the first answer.
 *
 * Imported by App.vue, never lazily: a chunk that has to be fetched when the connection is down may be on the printer.
 *
 * No sign-in goes anywhere new. The address Control has open gets what its own HTTP client already sends there (sign-in.ts); any other
 * address gets a bare request, which the printer takes from someone nearby (LAN_GATE_CONTRACT section 11) or refuses.
 *
 * Every press dials the printer's own way anew, whatever was refused before it (KAN-14048): the ways over a held connection
 * send on it, and the ways beside them make their own.
 */
import Vue from 'vue'
import { heardThere, namedLast, noteAnotherThere, noteSeen, seenThere, spellings, useAliases } from './connection-proof'
import { signInFor } from './sign-in'
import { openLine, socketOf, type StopLine } from './stop-socket'
import { idText, idTexts, normalId } from '@/services/muon-cloud/ids'
import { wtStopUrl } from '@/services/muon-cloud/wt'
import store from '@/store'
import router from '@/router'
import { httpClientActions } from '@/api/httpClientActions'
import type { InstanceConfig } from '@/store/config/types'
import { printerTransportBinding } from '@/services/managed-session/httpTransportBinding'
import { accessForStop, cloudState, heldConnection } from '@/services/muon-cloud/state'
import { discoveryState, lanAddresses, lanFetch, localNetworkPermission, refreshCloudNearby } from '@/services/muon-cloud/discovery'
import { CLOUD_NEARBY_TTL_MS, freshNearby } from '@/services/muon-cloud/local-presence'
import { localSession } from '@/services/muon-cloud/local-session'
import { deferred } from '@/services/muon-cloud/deferred-open'
import { cloudRouteOpen } from '@/services/muon-cloud/endpoint-hooks'
import { forgetFailed, triesOf } from '@/services/muon-cloud/secure-tries'
import { isPrinterSecureOrigin } from '@/services/secure-origin'
import { pageBlocksPrinter } from '@/util/page-blocks-printer'
import { compareIdentity, verifyLocalIdentity } from '@/services/muon-cloud/identity-check'
import { noSessionKnown } from '@/services/muon-cloud/api'
import { postOnce } from '@/services/muon-cloud/iroh'
import { dialLanPrinter, heldLanId, heldLanSession, realWtDeps, wtTargetFor } from '@/services/muon-cloud/wt-route'
import { compareNames, printerWords } from '@/services/muon-cloud/printer-names'
import { entryIn, mayBe, notSameAs, savedNames, stopBy, stopIdOf } from '@/services/muon-cloud/same-printer'
import { knownAddresses } from '@/services/muon-cloud/known-addresses'
import { isPrivateAddress } from '@/services/muon-cloud/private-address'
import { pairableRefusal } from '@/services/muon-ble/refusal'
import { lnaSupported, plainUrl, provesItself } from '@/services/muon-cloud/ways-in'
import { mayTakeKey } from '@/services/muon-cloud/saved-address'
import { secureNameOf } from '@/services/secure-origin/hosted'
import { isManagedApiUrl, isTransportApiUrl, isWebTransportApiUrl } from '@/services/muon-cloud/origin'
import { backgroundBluetoothFor, wantsBluetoothFor } from '@/services/muon-ble/link'
import { savedName } from '@/services/muon-cloud/directory'
import { printerNameParts } from '@/util/printer-name'
import { anotherHere, isActiveSlug, isForeignSlug, pageTarget, plainHostsOnPage, resolveSlug, unsavedFor } from '@/services/printer-pages'
import { namesDiffer, NO_NAME, stopName } from './real-name'
import { type StopAnswer, type StopReport, type StopRoutes, type StopTarget, type StopWay } from './emergency-stop'

const STOP_PATH = '/printer/emergency_stop'
/** How long a printer at an address may take to say who it is: less than the 2 s in which a press must be answered. */
const WHO_MS = 1500

type Send = StopWay['send']

/** Moonraker answers a stop it took with `{"result": "ok"}`. A page from something else at that address is not that. */
function read (status: number, body: unknown): StopAnswer {
  if (status === 401 || status === 403) return 'refused'
  if (status < 200 || status > 299) return 'error'
  return typeof body === 'object' && body !== null && 'result' in body ? 'stopped' : 'error'
}

async function readResponse (response: Response): Promise<StopAnswer> {
  return read(response.status, await response.json().catch((): null => null))
}

/** Over the HTTP client the open printer's pages use, with the sign-in it already sends to this address. */
async function overOpenClient (signal: AbortSignal, urgent: boolean): Promise<StopAnswer> {
  const response = await httpClientActions.post(STOP_PATH, undefined, {
    // Not `withAuth`: a refused stop must not sign the person out and take the page away.
    signal, urgent, withAuth: false, validateStatus: () => true
  })
  return read(response.status, response.data)
}

/** With no sign-in, but for the one the page already sends to this address (signInFor). */
async function bare (apiUrl: string, signal: AbortSignal, headers?: Record<string, string>): Promise<StopAnswer> {
  return readResponse(await lanFetch(`${apiUrl.replace(/\/+$/, '')}${STOP_PATH}`, {
    method: 'POST', credentials: 'omit', cache: 'no-store', redirect: 'error', signal, ...(headers ? { headers } : {})
  }))
}

/** Whether this HTTPS page's plain request never leaves: mixed content, or local network access refused. */
async function shutByBrowser (): Promise<boolean> {
  const permission = await localNetworkPermission()
  return permission === 'denied' || (permission === 'unknown' && !lnaSupported())
}

/**
 * Whether the page's own HTTP client is on `apiUrl`, with its sign-in. Where that cannot be read (no client yet) it is not: the
 * stop goes to the address all the same, without it.
 */
function openClientAt (apiUrl: string): boolean {
  try {
    return httpClientActions.defaults.baseURL === apiUrl && !printerTransportBinding.remote
  } catch {
    return false
  }
}

const clientSignedIn = (): boolean => !!httpClientActions.defaults.headers?.common?.Authorization

function atItsAddress (target: StopTarget): Send {
  return async (signal, report) => {
    // Sent, unless the browser is known to shut this request in. Not waited for: the send goes now.
    if (location.protocol !== 'https:' || !/^http:/i.test(target.apiUrl)) report?.sent()
    else shutByBrowser().then(shut => { if (!shut) report?.sent() })
    // The page's client goes to the address the page has: asked before each try, as the page may have moved on.
    if (target.store && openClientAt(target.apiUrl)) {
      let answer = await overOpenClient(signal, true)
      // The sign-in may only have run out: once more, with a fresh one.
      if (answer === 'refused' && openClientAt(target.apiUrl) && clientSignedIn()) answer = await overOpenClient(signal, false)
      if (answer !== 'refused') return answer
    }
    return bare(target.apiUrl, signal)
  }
}

/**
 * A way over a connection of the stop's own (stop-socket.ts, KAN-14154): one a press, with no second try. Closed once it has
 * its answer, or when the press ends. "Stopped" only where who is there was said on this very connection. `other`: that is
 * another printer; undefined where it did not say.
 */
function onLine (apiUrl: string, own: boolean, send: (line: StopLine, signal: AbortSignal, report?: StopReport, other?: boolean) => Promise<StopAnswer>): Send {
  return async (signal, report) => {
    const line = await openLine(apiUrl, signal, own, signInFor(apiUrl))
    if (!line) {
      report?.over?.()
      return 'lost'
    }
    try {
      const said = await line.said()
      if (said) report?.named?.(apiUrl, said.id, said.name)
      else {
        const called = await line.called()
        if (called) report?.named?.(apiUrl, null, called)
      }
      const answer = await send(line, signal, report, said ? !!report?.heard?.(said) : undefined)
      if (said || answer !== 'stopped') {
        report?.from?.(apiUrl)
        return answer
      }
      report?.unsure?.(apiUrl)
      return 'lost'
    } finally {
      line.close()
      report?.over?.()
    }
  }
}

/**
 * Beside `atItsAddress`, by the rule for every connection made during a press: who is there is asked on this very connection.
 * This printer gets the stop at once, another one nothing. One that does not say in its time (SAYS_WITHIN_MS) gets it too.
 */
function onItsOwnLine ({ apiUrl, id }: StopTarget): Send {
  return onLine(apiUrl, true, async (line, _signal, report, other) => {
    const known = !!id && idText((await line.said())?.id) === idText(id)
    return (other ?? report?.gone?.()) || report?.needless?.() ? 'lost' : line.stop(report?.sent, known)
  })
}

/** The managed connection Control already holds to it, over Bluetooth or Muon3D, whichever it is on. */
function overHeld (id: string): Send {
  return async (signal, report) => {
    const transport = await heldConnection(id)
    if (!transport) report?.absent?.()
    if (!transport || signal.aborted || report?.needless?.()) return 'lost'
    return readResponse(await transport.fetch(STOP_PATH, { method: 'POST', signal }, undefined, report?.sent))
  }
}

/**
 * After a printer did not know this browser's key, the least wait before that way dials it again in the same press: it lets
 * few such in. Every press dials each way afresh (`newPress`).
 */
export const UNKNOWN_KEY_GAP_MS = 10_000
const notKnown = new Map<string, number>()
/** A new press: what a printer said of this browser's key in an earlier one holds back none of its ways. */
const newPress = () => notKnown.clear()

/** Whether `way` is waiting out UNKNOWN_KEY_GAP_MS. */
const gapHolds = (way: string): boolean => Date.now() - (notKnown.get(way) ?? -Infinity) < UNKNOWN_KEY_GAP_MS

/** For tests: forgets which ways' keys a printer did not know. */
export function forgetStopGaps () {
  notKnown.clear()
}

/**
 * One dial of this press's own. What it says decides: a key that was removed ends the way, one not known waits
 * UNKNOWN_KEY_GAP_MS within this press, and anything else is tried again while the press lives.
 */
async function freshDial (way: string, dial: () => Promise<Response>): Promise<StopAnswer> {
  if (gapHolds(way)) return 'lost'
  try {
    return await readResponse(await dial())
  } catch (error) {
    const why = pairableRefusal(error)
    if (why === 'revoked') return 'refused'
    if (why === 'unknown') notKnown.set(way, Date.now())
    throw error
  }
}

/** A connection of its own through Muon3D: the held one may be on Bluetooth, dead, or waiting out its backoff. */
function overMuon3d (id: string): Send {
  return async (signal, report) => {
    try {
      return await freshDial(`cloud:${id}`, async () => {
        const grant = await accessForStop(id, signal)
        // The dial is by this printer's own id, whatever the grant says: only the holder of that key can answer. A grant that
        // names another printer is still none for this one, as when a printer is opened (selectTransport.ts): this way ends.
        if (grant.printer_id && idText(grant.printer_id) !== idText(id)) {
          report?.over?.()
          throw new Error('The grant is for another printer')
        }
        return postOnce(grant.relay_url, id, 'cloud', STOP_PATH, signal, report?.sent, report?.needless)
      })
    } catch (error) {
      // The service's own no (401, 403, 404) ends this way for this press, and is no printer's refusal. A 401 reaches here
      // only after the client has renewed the sign-in once and asked again, and a renewal that got no answer says so
      // (muon-cloud/api.ts): one try at it a press. Anything else is tried again.
      const { status, body } = (error ?? {}) as { status?: number, body?: { renewal_failed?: boolean } }
      if (status === 401 || status === 403 || status === 404 || body?.renewal_failed) report?.over?.()
      throw error
    }
  }
}

/** The WebTransport session Control holds to it (KAN-9628). */
function overHeldLan (id: string): Send {
  return async (signal, report) => {
    const transport = heldLanSession(id)
    if (!transport) report?.absent?.()
    if (!transport || signal.aborted) return 'lost'
    return readResponse(await transport.fetch(STOP_PATH, { method: 'POST', signal }, undefined, report?.sent))
  }
}

/** The most one press dials one address over WebTransport, both paths together, and all addresses together. */
export const STOP_DIALS_PER_ADDRESS = 8
export const STOP_DIALS_IN_ALL = 16
/** The waits between one path's tries of one address. The first is at once. */
const STOP_DIAL_GAPS_MS = [500, 1000, 2000]

/**
 * WebTransport sessions of the stop's own on this network: the held one may be dead, or the printer not open yet.
 * The stop's own path (KAN-12853) and the ordinary one are tried at once, so a printer without the first, or with no
 * place left on it, loses no time. A printer limits how often and how many at once it is dialled, so the tries here are
 * few and spaced, one at a time on each path of each address, and counted: the stop's path first.
 */
function overNewLan (id: string, press: Press): Send {
  return async (signal, report) => {
    const target = stopWtTarget(id)
    // A stop raises no browser question: the other ways go at once all the same.
    if (!target || ['prompt', 'denied'].includes(await localNetworkPermission())) {
      report?.absent?.()
      return 'lost'
    }
    // A session Control holds spends tries of its own when it redials: they come out of the ordinary path's share.
    const tries = STOP_DIAL_GAPS_MS.length + (heldLanSession(id) ? 0 : 1)
    let left = STOP_DIALS_IN_ALL
    let refused = false
    let done = false
    /** Sends of this way still waiting for their answer. */
    let out = 0
    let finish!: (answer: StopAnswer) => void
    const answered = new Promise<StopAnswer>(resolve => { finish = resolve })

    /** The addresses of this way where its dial met another printer: not dialled again. */
    const another = new Set<string>()
    /** The ordinary path's wait at one address after a refusal that names an unknown key. The stop's own path has none. */
    const gapKey = (addr: string) => `wt:${id}:${addr}`
    const depsFor = (addr: string, ordinary: boolean) => ({
      ...realWtDeps,
      dial: async (...args: Parameters<typeof realWtDeps.dial>) => {
        try {
          return await realWtDeps.dial(...args)
        } catch (error) {
          const message = (error as Error | null)?.message ?? ''
          // A plain 'wt: refused' only says this client was turned away (no place left, say): it starts no wait.
          // What bounds these dials is the press's own limits (STOP_DIALS_PER_ADDRESS, STOP_DIALS_IN_ALL).
          if (ordinary && pairableRefusal(error) === 'unknown') notKnown.set(gapKey(addr), Date.now())
          if (/^wt: wrong printer/.test(message)) {
            another.add(addr)
            metThere(addr, id, press)
          }
          throw error
        }
      }
    })

    const once = async (addr: string, urlFor?: typeof wtStopUrl): Promise<StopAnswer> => {
      // Each fresh session is bound to this printer before any request: the browser accepts only the certificate pinned for
      // this printer id, and the session then checks the printer's own id. A different printer at the same address never
      // receives the stop. No pinned certificate means no dial.
      const session = await dialLanPrinter(id, { ...target, addrs: [addr] }, depsFor(addr, !urlFor), { probe: false, urlFor })
      if (!session) return 'lost'
      // Shown by its own key to be at this address.
      noteSeen(id, plainUrl(addr))
      const hangUp = () => session.close()
      try {
        if (signal.aborted || done || report?.needless?.()) return 'lost'
        signal.addEventListener('abort', hangUp, { once: true })
        report?.sent()
        out += 1
        try {
          const answer = await readResponse(await session.fetch(STOP_PATH, { method: 'POST', signal }))
          if (answer !== 'refused') report?.unanswered?.()
          return answer
        } catch (error) {
          report?.unanswered?.()
          throw error
        } finally {
          out -= 1
        }
      } catch {
        return 'lost'
      } finally {
        signal.removeEventListener('abort', hangUp)
        hangUp()
      }
    }

    const path = async (addr: string, count: number, urlFor?: typeof wtStopUrl) => {
      for (let n = 0; n < count && !done && !signal.aborted; n++) {
        if (n) await new Promise(resolve => setTimeout(resolve, STOP_DIAL_GAPS_MS[n - 1]))
        if (done || signal.aborted || another.has(addr) || (!urlFor && gapHolds(gapKey(addr)))) return
        // The held session is dialling the ordinary path already.
        if (!urlFor && (heldLanSession(id) as { pending?: boolean } | null)?.pending) continue
        if (left <= 0) return
        left -= 1
        const answer = await once(addr, urlFor)
        if (answer === 'stopped') {
          done = true
          return finish('stopped')
        }
        if (answer === 'refused') {
          refused = true
          // Not once another path has stopped it, nor while another of its sends is unanswered.
          if (!done && !out) report?.refused()
          return
        }
      }
    }

    // The stop's path on every address first: where tries run short, it has had them.
    const loops = [
      ...target.addrs.map(addr => path(addr, tries, wtStopUrl)),
      ...target.addrs.map(addr => path(addr, tries))
    ]
    // Nothing more to try: a refusal is an answer; silence stands until the press gives up, or it would all start again.
    Promise.all(loops).then(() => {
      if (refused || signal.aborted) finish(refused ? 'refused' : 'lost')
      else signal.addEventListener('abort', () => finish('lost'), { once: true })
    })
    return answered
  }
}

/**
 * Muon3D's nearby entry for it, or the last one there was on this network where the list has none now (KAN-14122): every
 * press has the ways of the press before it. What goes there still has to prove, or say, that it is this printer.
 */
function listedNearby (id: string) {
  const is = (p: { printerId: string }) => idText(p.printerId) === idText(id)
  return discoveryState.cloud.find(is) ?? (discoveryState.lastListed ?? []).find(is)
}

/** Where to dial it over WebTransport: as for connecting, or a locked printer's way kept for the stop (KAN-12749). */
function stopWtTarget (id: string) {
  const listed = listedNearby(id)
  // With no certificate pinned for it nothing is dialled: there would be nothing to know the printer by.
  return [wtTargetFor(listed), wtTargetFor(listed?.stopAt)].find(target => !!target?.wt.cert_hashes?.length) ?? null
}

/** Whether the list offers that way. Never a reason for the other ways not to be sent. */
function offersLan (id: string): boolean {
  try {
    return !!stopWtTarget(id)
  } catch {
    return false
  }
}

/**
 * A dial of its own over Bluetooth: chosen as the route, or the link that stays up beside another one (KAN-10442). The link is
 * kept by, and dialled to, this id's key.
 */
function overBluetooth (id: string): Send {
  return async (signal, report) => {
    if (!backgroundBluetoothFor(id) && !wantsBluetoothFor(id)) {
      report?.absent?.()
      return 'lost'
    }
    // The relay's address is only for a browser with no endpoint yet, which holds no Bluetooth link either.
    return freshDial(`bluetooth:${id}`, () => postOnce(cloudState.config?.relay_url ?? '', id, 'bluetooth', STOP_PATH, signal, report?.sent, report?.needless))
  }
}

/**
 * An address it is known by that Control does not have open. Only a printer that says it is this one is stopped there, never
 * one that says nothing. Not tried where the browser would block it or ask the person first.
 * On purpose, with a known id: no stop goes to such an address before it has said who is there, and none once another way
 * has confirmed exactly this printer, because an address that has not said may be another printer's. "The first stop
 * always goes out" is about the open connection and an entry without an id, not about this way.
 * With `press` (a known id), a saved address of this printer where nobody has been heard yet gets the stop too, WHO_MS
 * after the press, carrying no sign-in, and whatever it answers is not confirmed (`mayGoUnheard`, KAN-14048).
 * One exception, at the address this printer is saved at (`own`, or `home`): an id saved nowhere here may be this printer,
 * set up afresh. It gets the stop whatever name it gives, as on the printer's own page, and is never called stopped
 * (emergency-stop.ts).
 * `line`: who is there is asked, and the stop sent, on this one connection instead of by requests (KAN-14154).
 * `home`: the address this printer is saved at, for a page that is not connected and so has none of its own (KAN-14344).
 */
function atOtherAddress (id: string, apiUrl: string, own = false, press?: Press, line?: StopLine, home = false): Send {
  return async (signal, report) => {
    if (location.protocol === 'https:' && !/^https:/i.test(apiUrl) && await localNetworkPermission() !== 'granted') return 'lost'
    const unheard = () => !!press && mayGoUnheard(id, apiUrl, press)
    const signIn = signInFor(apiUrl)
    const who = line ? await line.who([id]) : await verifyLocalIdentity(apiUrl, [id], WHO_MS, signIn)
    if (who.verdict === 'match') report?.named?.(apiUrl, id)
    if (who.verdict === 'mismatch') report?.named?.(apiUrl, who.foundId, who.foundName)
    if (who.verdict === 'unknown' && who.foundName) report?.named?.(apiUrl, null, who.foundName)
    // Once the press is over, what was answered is noted nowhere.
    if (signal.aborted) return 'lost'
    // At the printer's own address, one that answers that it can't say who it is gets the stop all the same: it is then
    // reported as not confirmed. Silence, or another printer's answer, does not.
    const cannot = own && who.verdict === 'unknown' && !!who.cannot
    if (who.verdict === 'match') noteSeen(id, apiUrl)
    if (who.verdict === 'mismatch') noteAnotherThere(apiUrl, who.foundId)
    const isNew = who.verdict === 'mismatch' && !knownPrinter(who.foundId) && isSavedAt(id, apiUrl)
    // At the address it is saved at, an id saved nowhere here gets the stop whatever name it gives, or none, and whatever the
    // lists say of this printer being online: in doubt, send. It is never called stopped, and its name decides the words only.
    // Once this printer has proved itself by its own key in this press, the press is over and nothing goes (`needless`).
    const afresh = isNew && (own || home)
    // Silent or locked, where this printer was seen earlier and no other since: sent once the question has had its
    // time (WHO_MS), and never counted as stopped.
    const blind = !cannot && (who.verdict === 'unknown' || who.verdict === 'refused') && (seenThere(id, apiUrl) || (own && afreshLastAt(id, apiUrl)))
    let nobody = !cannot && !blind && (who.verdict === 'unknown' || who.verdict === 'refused') && unheard()
    if (nobody) {
      // Time for a dial by this printer's key to meet another printer at this address first.
      await new Promise(resolve => setTimeout(resolve, Math.max(0, press!.at + WHO_MS - Date.now())))
      nobody = unheard()
    }
    // Refused at its door by an address that has not proved itself: nothing is sent, and it is not the printer's refusal.
    if (own && who.verdict === 'refused' && !blind && !nobody && !signal.aborted) report?.shut?.()
    if ((who.verdict !== 'match' && !cannot && !blind && !nobody && !afresh) || signal.aborted || report?.needless?.()) return 'lost'
    if (!line) report?.sent()
    // Only the send where nobody was heard goes without the sign-in. It repeats on every retry while the press lives.
    const answer = line ? await line.stop(report?.sent, who.verdict === 'match' && !!press) : await bare(apiUrl, signal, nobody ? undefined : signIn)
    // At an address that is not the target's own nobody else asks who took it: it has said so here, and it is not this one.
    if (afresh && !own && who.verdict === 'mismatch') {
      if (answer === 'stopped') report?.another?.(apiUrl, { id: who.foundId, name: who.foundName })
      return answer === 'stopped' || answer === 'refused' ? 'lost' : answer
    }
    // Where nobody was heard, neither a yes nor a no is this printer's word.
    if (answer === 'lost' || (!nobody && (!blind || answer !== 'stopped'))) {
      report?.from?.(apiUrl)
      return answer
    }
    report?.unsure?.(apiUrl)
    return 'lost'
  }
}

/**
 * Whether the printer `id`, which calls itself `name`, is the one the forgotten entry was saved for: by the rule by which the
 * entry would have been given its key unasked, or by the entry's very name and serial. That another entry has both as well
 * tells no two printers apart: it is most likely the same one, set up again or saved twice, and a stop that never came is
 * worse than one too many. Never one that is saved here under a different name, nor one the person said it is not.
 * A default name (real-name.ts) may count here: only in favour of sending, for the same reason. It never confirms a stop
 * (KAN-14344).
 */
function isForgotten (entry: InstanceConfig, id: string, name: string | null | undefined): boolean {
  const saved = (store.state.config.instances as InstanceConfig[]).filter(i => savedText(i?.endpointId)?.toLowerCase() === id)
  if (!name || !mayBe(entry, id, [name]) || saved.some(i => namesDiffer(i, entry))) return false
  const plain = (n: string) => n.trim().toLowerCase()
  const names = savedNames(entry)
  return mayTakeKey(entry, id, [name]) || compareNames(names, [name]) === 'same' || names.map(plain).includes(plain(name))
}

/**
 * Where a forgotten entry without a key was (KAN-13412): only a printer that says it is that one is stopped there. As
 * `atOtherAddress`, for one that is known by its name alone; a name never says that it has stopped.
 */
function atLostAddress (target: StopTarget, entry: InstanceConfig, line?: StopLine): Send {
  const { apiUrl } = target
  const isIt = (id: string, name: string | null | undefined) => (id === idText(target.alsoBy) && !target.alsoGuess) || isForgotten(entry, id, name)
  return async (signal, report) => {
    if (location.protocol === 'https:' && !/^https:/i.test(apiUrl) && await localNetworkPermission() !== 'granted') return 'lost'
    const signIn = signInFor(apiUrl)
    // Held to no printer's key, so whoever is there is named.
    const who = line ? await line.who(['none']) : await verifyLocalIdentity(apiUrl, ['none'], WHO_MS, signIn)
    // Silent or locked: it goes, as for any printer saved without an id. Nothing heard or kept before the press holds it back.
    const goes = who.verdict === 'mismatch' ? isIt(who.foundId, who.foundName) : true
    if (goes && who.verdict === 'mismatch') noteSeen(who.foundId, apiUrl)
    else if (who.verdict === 'mismatch') noteAnotherThere(apiUrl, who.foundId)
    if (!goes || signal.aborted || report?.needless?.()) return 'lost'
    if (line) return line.stop(report?.sent)
    report?.sent()
    return bare(apiUrl, signal, signIn)
  }
}

/**
 * Every address Muon3D's nearby list has for it now, a locked printer's too (KAN-12781). Never a reason for the other
 * ways not to be sent.
 */
function listedAddresses (id: string): string[] {
  try {
    const listed = listedNearby(id)
    return [listed, listed?.stopAt].flatMap(at => {
      if (!at) return []
      const secure = secureNameOf({ secure_name: at.secureName })
      return [...(secure ? [`https://${secure}`] : []), ...at.localAddrs.map(plainUrl)]
    })
  } catch {
    return []
  }
}

/**
 * Where the page that asks "Connect anyway" would connect to it (KAN-13413): the stop waits for no answer to that. They are
 * the nearby list's addresses, kept while the list cannot be read, and its own network name. Each still has to say it is
 * this printer. Never a reason for the other ways not to be sent.
 */
function pageAddresses (id: string): string[] {
  try {
    return plainHostsOnPage(id).map(plainUrl)
  } catch {
    return []
  }
}

/**
 * The answer of whichever address stops it, at once; else the last to come in. One where two printers have named themselves
 * waits for the others. The report says whose answer it is.
 */
function firstStopped (sends: Array<{ url: string, answer: Promise<StopAnswer> }>, report?: StopReport): Promise<StopAnswer> {
  return new Promise(resolve => {
    let left = sends.length
    let settled = false
    if (!left) resolve('lost')
    for (const { url, answer: asked } of sends) {
      asked.then(answer => {
        left -= 1
        const stops = answer === 'stopped' && !report?.doubted?.(url)
        if (settled || (!stops && left)) return
        settled = true
        report?.from?.(url)
        resolve(answer)
      })
    }
  })
}

/**
 * The list is read again as the stop goes, once a press: the printer may have moved since it was last read, or no page
 * has read it. What it has that `tried` does not is stopped there, each once it says it is this printer (KAN-12781).
 */
function atNewlyListed (id: string, tried: string[]): Send {
  let read: Promise<unknown> | null = null
  return async (signal, report) => {
    read ??= refreshCloudNearby().catch(() => {})
    await read
    if (signal.aborted) return 'lost'
    const fresh = listedAddresses(id).filter(url => !tried.includes(url))
    if (!fresh.length) report?.absent?.()
    // They share the report, so none of them says by itself whose answer this way gives.
    const each = report && { ...report, from: undefined }
    return firstStopped(fresh.map(url => ({ url, answer: atOtherAddress(id, url)(signal, each).catch((): StopAnswer => 'lost') })), report)
  }
}

function otherAddresses (target: StopTarget, id: string): string[] {
  const entries = ((store.getters['config/getInstances'] ?? []) as InstanceConfig[])
    .filter(i => idText(savedText(i.endpointId) ?? savedText(i.stopId)) === idText(id))
  const saved = entries.map(i => i.apiUrl).filter(url => !!savedText(url))
  // An entry saved at a numeric address keeps the printer's own name beside it: it still finds one that moved (KAN-13896).
  const names = entries.map(i => savedText(i.mdnsHost)).filter((h): h is string => !!h && /\.local$/i.test(h)).map(h => plainUrl(h.toLowerCase()))
  const known = knownAddresses(id).map(host => `http://${host.includes(':') ? `[${host}]` : host}`)
  const all = [...new Set([...saved, ...known, ...listedAddresses(id), ...pageAddresses(id), ...names])].filter(url => url && url !== target.apiUrl)
  // Its own address, held back above: only once it proves itself.
  if (target.moved && target.apiUrl) all.push(target.apiUrl)
  return all.filter(url => !isTransportApiUrl(url))
}

/**
 * Whether `id` is a printer this browser has saved or this account holds. One that is neither, at the address of a saved
 * printer, may be that printer installed afresh, which gives it a new id.
 */
export function knownPrinter (id: string): boolean {
  const same = (other: unknown) => typeof other === 'string' && other.toLowerCase() === idText(id)
  const saved: unknown = store.state.config.instances
  return (Array.isArray(saved) && saved.some(i => same(i?.endpointId))) || cloudState.printers.some(p => same(p?.id))
}

/** Each saved entry's id, address, and the machine names it is saved under. A damaged list has none. */
function savedPlaces (): Array<{ id: string | undefined, at: URL, names: string[] }> {
  const saved: unknown = store.state.config.instances
  return (Array.isArray(saved) ? saved : []).flatMap(i => {
    try {
      const mdns = savedText(i.mdnsHost)
      const names = [hostOfUrl(i.apiUrl), ...(mdns ? [bareHost(mdns)] : [])]
      return [{ id: savedText(i.endpointId)?.toLowerCase(), at: new URL(i.apiUrl), names }]
    } catch { return [] }
  })
}

/** Whether the printer `id` is saved here at this very address. One only heard of nearby has the id it was heard with. */
function isSavedAt (id: string, apiUrl: string): boolean {
  try {
    const { host } = new URL(apiUrl)
    return savedPlaces().some(p => p.id === idText(id) && p.at.host === host)
  } catch {
    return false
  }
}

/** What a press knows of itself, for the ways it makes. */
interface Press {
  /** When they were made: at the press. */
  at: number;
  /** The machines where a dial by this printer's key, made to that address, met another printer. */
  metAnother: Set<string>;
}

/** A host however it is written: lower case, no brackets, no trailing dot. */
const bareHost = (host: string): string => host.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase()

const hostOfUrl = (url: string): string => {
  try { return bareHost(new URL(url).hostname) } catch { return '' }
}

/**
 * An address that can only be on a network of one's own: a literal private or link-local one, this machine, or a .local
 * name. Not a provider's shared range (100.64/10), nor any other name: those may lead anywhere.
 */
function isHomeAddress (apiUrl: string): boolean {
  const host = hostOfUrl(apiUrl)
  if (host === 'localhost' || host === '::1' || /^127(\.\d+){3}$/.test(host) || host.endsWith('.local')) return true
  return isPrivateAddress(host) && !host.startsWith('100.')
}

/**
 * Whether a stop for `id` may go to `apiUrl` with nobody heard there (KAN-14048): a home address this printer is saved at,
 * where nothing was heard since this page last changed network, no printer saved under another id is, and no dial of this
 * press met another one. In doubt, not.
 */
/**
 * A dial by this printer's key met another printer at `addr`, which does not say which one it is: the address itself is
 * asked. Only a printer saved here as another one counts (`metAnother`); one nobody here knows, or no answer, holds nothing
 * back, and nothing waits for the question.
 */
function metThere (addr: string, id: string, press: Press) {
  const url = plainUrl(addr)
  askWho(url, [id]).then(found => {
    if (found?.verdict === 'mismatch' && !!found.foundId && knownPrinter(found.foundId)) press.metAnother.add(hostOfUrl(url))
  }).catch(() => { /* nobody named: nothing held back */ })
}

function mayGoUnheard (id: string, apiUrl: string, press: Press): boolean {
  try {
    if (!isHomeAddress(apiUrl) || !isSavedAt(id, apiUrl) || heardThere(apiUrl)) return false
    const places = savedPlaces()
    // Every name and number of this machine: the address, what Control heard it also is, and what this printer's own
    // entries there keep beside it. The port does not count.
    const machine = new Set(spellings(apiUrl).map(bareHost))
    for (const p of places) if (p.id === idText(id) && p.names.some(n => machine.has(n))) for (const n of p.names) machine.add(n)
    return ![...machine].some(n => press.metAnother.has(n)) &&
      !places.some(p => !!p.id && p.id !== idText(id) && p.names.some(n => machine.has(n)))
  } catch {
    return false
  }
}

/** The id last named where the printer `id` is saved is one nobody here knows: that may be it, installed afresh. */
function afreshLastAt (id: string, apiUrl: string): boolean {
  const there = namedLast(apiUrl)
  return !!there && there !== idText(id) && !knownPrinter(there) && isSavedAt(id, apiUrl)
}

/**
 * Whether the last printer that named itself at `apiUrl` is another one than `id`, and known here (KAN-13648): then the
 * stop asks that address first. Not where it is the printer the page shows (`onPage`), nor at an address that is its own
 * proof, such as the one that served this page. Not where that printer is saved at another port of the same machine: the
 * note is by machine, and says nothing of this port.
 */
export function anotherLastAt (id: string, apiUrl: string, onPage?: string): boolean {
  const there = namedLast(apiUrl)
  if (!there || there === idText(id) || there === onPage || !knownPrinter(there) || provesItself(apiUrl)) return false
  try {
    const { hostname, port } = new URL(apiUrl)
    return !savedPlaces().some(p => p.id === there && p.at.hostname === hostname && p.at.port !== port)
  } catch {
    return true
  }
}

/** The name of the printer that named itself last at `apiUrl`, as it is known here: '' for none. */
function nameLastAt (apiUrl: string): string {
  const there = namedLast(apiUrl)
  const saved = (store.state.config.instances as InstanceConfig[]).find(i => savedText(i?.endpointId)?.toLowerCase() === there)
  const name = stopName((saved && nameOf(saved)) || cloudState.printers.find(p => idText(p?.id) === there)?.name)
  return name === NO_NAME ? '' : name
}

/** A saved value as text. A damaged entry is read before the first send, so nothing here may throw. */
const savedText = (value: unknown) => typeof value === 'string' ? value : null
function nameOf (entry: InstanceConfig): string | undefined {
  try { return savedName(entry) } catch { return undefined }
}

/** What a saved entry says of where its stop goes: its own key, or beside its address the one met there before (`alsoBy`). */
function keysOf (i: InstanceConfig | null | undefined): Pick<StopTarget, 'id' | 'alsoBy' | 'alsoGuess' | 'alsoOwn'> {
  const id = savedText(i?.endpointId)
  let alsoBy: string | null = null
  try { alsoBy = stopIdOf(i) } catch { /* damaged: its address is all there is */ }
  return { id, ...(alsoBy ? { alsoBy } : {}), ...(alsoBy && i?.stopGuess ? { alsoGuess: true as const } : {}), ...(alsoBy && i?.stopOwn ? { alsoOwn: true as const } : {}) }
}

/** For a stop that goes by more than the address: only this entry's own, whatever else is saved there. */
const entryPart = (i: InstanceConfig | undefined) => i && !savedText(i.endpointId) ? { entry: i } : {}

/** Two printers can be saved at one address (KAN-9809): the open one is marked, and with no mark it is not guessed. */
function savedAt (apiUrl: string): InstanceConfig | undefined {
  const here = (store.state.config.instances as InstanceConfig[]).filter(i => i?.apiUrl === apiUrl)
  return here.length > 1 ? here.find(i => i.active) : here[0]
}

/**
 * The printer Control is connected to, from the connection and nothing else. `activePrinterId` is the last printer
 * opened through Muon3D: it is kept in storage, a page on a local printer never clears it, and it names the open printer only
 * while Control really is on that route. A local printer is the entry saved at the address that is open, not whichever entry
 * is marked active.
 */
function connected (): ReturnType<StopRoutes['connected']> {
  const apiUrl = store.state.config.apiUrl
  if (isWebTransportApiUrl(apiUrl)) {
    const live = localSession.instance?.apiUrl === apiUrl ? localSession.instance : null
    // With nothing else left to say which printer, the session Control still holds does.
    return { id: savedText(live?.endpointId) ?? heldLanId(), savedName: live ? nameOf(live) : undefined }
  }
  if (isManagedApiUrl(apiUrl)) return { id: printerTransportBinding.remote ? cloudState.activePrinterId : null }
  const open = savedAt(apiUrl)
  const entry = entryPart(open)
  const live = localSession.instance
  if (live?.apiUrl !== apiUrl) return { ...keysOf(open), savedName: open && nameOf(open), ...entry }
  // Opened by its address alone, it is whichever printer answered there and said who it is. Never the id of the entry saved at
  // that address: opening an address marks that entry active whichever printer it names.
  // The same where the entry has no key and the session took the one that printer gave (printer-pages): `learned`.
  const id = savedText(live.endpointId) ?? live.learnedId ?? null
  return { ...(id ? { id } : keysOf(live)), savedName: nameOf(live), ...entry, ...(id && entry.entry ? { learned: true as const } : {}) }
}

/**
 * The last printer, while nothing is open that a stop could name: its secure name did not answer (KAN-12763), or opening
 * it is still under way or broke off halfway (KAN-12781). The stop goes to it by its id, from any page. Undefined once
 * something is open, or it has been removed.
 */
function deferredPrinter (): StopTarget | undefined {
  const apiUrl = store.state.config.apiUrl
  if (apiUrl && (!isTransportApiUrl(apiUrl) || connected().id)) return undefined
  const saved = deferred.printer
  const kept = !!saved?.endpointId && (store.state.config.instances as InstanceConfig[])
    .some(i => !!savedText(i?.endpointId) && normalId(i.endpointId!) === savedText(saved.endpointId)?.toLowerCase())
  // The one asked for last comes before the one the page could not start on.
  const last = deferred.opening ?? (kept ? { id: saved!.endpointId!, name: saved!.name } : null)
  if (!last) return undefined
  return { id: last.id, apiUrl: '', name: stopName(last.name), savedName: stopName(last.name), store: store as unknown as StopTarget['store'] }
}

/**
 * The printer on the no-access screen: the one that refused this person (KAN-13215). Its stop goes to that address as for
 * the open printer, with the sign-in the page has for it, and at once. Undefined where nothing was refused.
 */
function refusedPrinter (): StopTarget | undefined {
  const refused = localSession.refused
  if (!refused || refused.apiUrl !== store.state.config.apiUrl) return undefined
  // The header's name, else the one it is saved under, as its card shows it.
  const shownName = stopName(store.getters['config/getDisplayName'] as string | undefined, router.currentRoute?.params?.printer)
  const name = shownName !== NO_NAME ? shownName : stopName(tryRead(() => (store.state.config.instances as InstanceConfig[] | undefined)?.find(i => i?.apiUrl === refused.apiUrl)?.name, undefined))
  // Only an id the refusal itself carries: one held over from another connection may be another printer's. What the address said
  // of itself is no id of the entry's: the stop goes by it, and it confirms nothing (`heard`).
  const id = refused.printerId || refused.reportedId || null
  const heard = !refused.printerId && !!id ? { heard: true as const } : {}
  // With no id yet, it may still be learned while the press lasts (ConnectingScreen).
  const lateId = () => localSession.refused?.apiUrl === refused.apiUrl ? localSession.refused.printerId || localSession.refused.reportedId || null : null
  // What is kept for the entry saved there goes with its stop here as well (KAN-13412). Not who the person said it is not:
  // the page is on this printer, and as with an open one its stop is for whoever that is.
  const open = tryRead(() => savedAt(refused.apiUrl), undefined)
  const kept = open && !savedText(open.endpointId) ? { ...entryPart(open), ...(id ? { learned: true as const } : keysOf(open)) } : {}
  return { ...kept, id, apiUrl: refused.apiUrl, name, store: store as unknown as StopTarget['store'], openAddress: true, ...heard, ...(id ? {} : { lateId }) }
}

/** The printers the person said this entry is not. */
const notSameOf = (i: InstanceConfig) => i.notSame?.length ? { notSame: i.notSame } : {}

/** What can be read, else `otherwise`: damaged saved data must never leave a stop without its printer. */
function tryRead<T, U> (read: () => T, otherwise: U): T | U {
  try { return read() } catch { return otherwise }
}

/** Which printer the page is for (`pageTarget`). */
const targetOnPage = (slug: string): ReturnType<typeof pageTarget> =>
  tryRead(() => pageTarget(slug), null) ?? { target: tryRead(() => resolveSlug(slug), null), lost: false }

/** The page's printer while Control is not on it yet: its own way in, never the printer Control was on before. */
function pagePrinter (): StopTarget | null | undefined {
  const slug = router.currentRoute?.params?.printer
  if (!slug) return refusedPrinter() ?? deferredPrinter()
  if (tryRead(() => isForeignSlug(slug), false)) return null
  if (tryRead(() => isActiveSlug(slug) && (!isManagedApiUrl(store.state.config.apiUrl) || !!connected().id), false)) return refusedPrinter()
  const { target: printer, lost } = targetOnPage(slug)
  // A printer only the service's list knows: the stop knows it as soon as the list has named it, unless two share the name.
  if (!printer) {
    const p = tryRead(() => unsavedFor(slug), null)
    return p ? { id: p.id, apiUrl: p.secureName ? `https://${p.secureName}` : '', name: stopName(p.name), store: store as unknown as StopTarget['store'] } : null
  }
  if (printer.kind !== 'cloud' && printer.kind !== 'local') return null
  const keys = printer.kind === 'cloud' ? { id: printer.printerId } : keysOf(printer.instance)
  const { id } = keys
  // With an id, a saved address is one to check first (otherAddresses). Without one, the address its entry holds always gets
  // the stop. Where no entry holds it any longer it is asked first, with an id or without, and no other entry is this one's.
  const kept = !id && printer.kind === 'local' ? { ...notSameOf(printer.instance), ...(lost ? {} : entryPart(printer.instance)) } : {}
  const was = lost && printer.kind === 'local' && savedText(printer.instance.apiUrl)
    ? { apiUrl: printer.instance.apiUrl, moved: true, lost: printer.instance }
    : {}
  return { ...keys, apiUrl: id || printer.kind === 'cloud' ? '' : printer.instance.apiUrl, name: stopName(slug), store: store as unknown as StopTarget['store'], ...kept, ...was, ...(id && tryRead(() => anotherHere(slug, id), false) ? { otherHere: true as const } : {}) }
}

/**
 * The page's own printer, asked with the sign-in its stop carries, so a locked one can say who it is. Null when this
 * is not that printer's address, or it did not say.
 */
async function signedInWho (apiUrl: string, ids: string[]) {
  if (!openClientAt(apiUrl)) return null
  const ask = (urgent: boolean) => httpClientActions.get('/server/muon/identity', { urgent, withAuth: false, validateStatus: () => true, timeout: WHO_MS })
  try {
    let response = await ask(true)
    // The sign-in may only have run out, as for the stop itself.
    if ([401, 403].includes(response.status) && openClientAt(apiUrl) && clientSignedIn()) response = await ask(false)
    if (response.status !== 200) return null
    const body = response.data as { result?: unknown } | undefined
    const found = compareIdentity(body?.result ?? body, ids)
    return found.verdict === 'unknown' && !found.foundName ? null : found
  } catch {
    return null
  }
}

/**
 * Both questions at once, within WHO_MS in all: the first that names a printer counts, so one that says nothing never
 * holds the other up.
 */
function askWho (apiUrl: string, ids: string[]) {
  type Named = Awaited<ReturnType<typeof signedInWho>>
  return new Promise<Named>(resolve => {
    let left = 2
    /** It gave a name and no id: that is all there is where the other question names nobody either. */
    let called: Named = null
    const done = (found: Named) => {
      clearTimeout(timer)
      resolve(found)
    }
    const timer = setTimeout(() => done(called), WHO_MS)
    const take = (found: Named) => {
      left -= 1
      if (found?.verdict === 'unknown' && found.foundName) called = found
      if (found?.verdict === 'match' || found?.verdict === 'mismatch') done(found)
      else if (!left) done(called)
    }
    signedInWho(apiUrl, ids).then(take, () => take(null))
    verifyLocalIdentity(apiUrl, ids, WHO_MS).then(take as (found: unknown) => void, () => take(null))
  })
}

/** The network name and the numbers the Wi-Fi search heard for one machine are one address (KAN-13215). */
useAliases(address => {
  try {
    const url = new URL(address)
    const found = (discoveryState.found ?? []).find(p => [p.host, ...(p.aliases ?? [])].some(h => new URL(plainUrl(h)).host === url.host))
    return found ? [found.host, ...(found.aliases ?? [])].map(plainUrl) : []
  } catch {
    return []
  }
})

/** The entry without a key a stop was pressed for, by its mark or itself. Undefined once it is gone or has a key. */
function savedEntry (entry: object | string): InstanceConfig | undefined {
  const list = (store.state.config.instances as InstanceConfig[]).filter(i => !!i && !i.endpointId)
  return typeof entry === 'string' ? list.find(i => i.stopMark === entry) : list[entryIn(list, entry as InstanceConfig)]
}

/** What the lists say of each printer by its id, as they were last seen here: '' for one that has gone from them. */
const listedAs = new Map<string, string>()

/** Each listed printer's name, addresses and certificates, as one text: changed, it is read again (`listChanged`).
 */
function listings (): string {
  try {
    const cloud = (discoveryState.cloud ?? []).map(p => [idText(p.printerId), JSON.stringify([p.secureName, p.localAddrs, p.wt?.cert_hashes, p.stopAt])])
    const found = (discoveryState.found ?? []).filter(p => p.endpointId).map(p => [idText(p.endpointId), JSON.stringify([p.host, p.aliases])])
    return JSON.stringify([...cloud, ...found].sort())
  } catch {
    return '[]'
  }
}

/** Shown anew by a list (gone and back, or with another address, name or certificate): earlier failures are in doubt. */
function listChanged (text: string) {
  const now = new Map<string, string>()
  for (const [id, as] of JSON.parse(text) as Array<[string, string]>) now.set(id, `${now.get(id) ?? ''}${as}`)
  for (const [id, as] of now) {
    if (listedAs.has(id) && listedAs.get(id) !== as) {
      try { forgetFailed(id) } catch (error) { console.error('Emergency stop: an earlier failure could not be forgotten', error) }
    }
    listedAs.set(id, as)
  }
  for (const id of listedAs.keys()) if (!now.has(id)) listedAs.set(id, '')
}

new Vue().$watch(listings, listChanged, { immediate: true })

/** A request from this https page to `url` never leaves it, or the printer's secure name has not answered in this session. */
function shutFromHere (url: string, id: string): boolean {
  // This computer itself is not shut in, and nor is a page on its own origin.
  try {
    if (new URL(url).origin === location.origin) return false
  } catch { /* judged by what follows */ }
  if (/^http:\/\//i.test(url)) return !/^http:\/\/(localhost|127\.[\d.]+|\[::1\])(?=[:/]|$)/i.test(url)
  try {
    return !!id && triesOf(id).name === 'unreachable' && isPrinterSecureOrigin(new URL(url))
  } catch {
    return false
  }
}

/** The way without the name may still work: it is offered to this browser, and has not failed in this session. */
function wtMayWork (id: string): boolean {
  const { lan } = triesOf(id)
  return offersLan(id) && lan !== 'missing' && lan !== 'failed'
}

/**
 * Whether it is a fact that nothing from this page can reach `target` (KAN-14730). In doubt it is not: whatever might still get
 * there, or has not been tried, or is not known yet, says no. For words only: what is sent, and when, does not depend on it.
 * `early`: asked for the line beside the stop only. A press never asks so, and always waits for the list of this network.
 */
function noWay (target: StopTarget, early = false): boolean {
  if (location.protocol !== 'https:' || lnaSupported() || cloudState.account) return false
  // A sign-in kept here and not refused may yet give a way, and so may one the console has not yet answered about.
  if (!cloudState.ready || !noSessionKnown()) return false
  // Until the list of this network has been read, the printer's secure name may not be known here. A read that failed, or one
  // from before the network changed, is none (KAN-14760).
  const listRead = discoveryState.cloudChecked && !!discoveryState.cloudAt
  // Beside the stop, a browser without local network access (lnaSupported above, the check the connecting code uses) can never
  // send from this page to a plain address, so the line need not wait for the list where every known address is plain
  // (KAN-15010). The list corrects the line when it comes.
  if (discoveryState.cloudFailed || (!listRead && !early)) return false
  const key = String(target.id || target.alsoBy || '')
  const id = key ? cloudState.printers.find(p => idText(p.id) === idText(key))?.id ?? key : ''
  if (id && (cloudRouteOpen(id) || backgroundBluetoothFor(id) || wantsBluetoothFor(id) || heldConnection(id) || heldLanSession(id) || wtMayWork(id))) return false
  const urls = [target.apiUrl, ...(id ? [...otherAddresses(target, id), ...listedAddresses(id)] : [])].filter(url => !!url)
  // With no address at all nothing says which ways it has.
  return !!urls.length && urls.every(url => (listRead || pageBlocksPrinter(url)) && shutFromHere(url, id))
}

export const stopRoutes: StopRoutes = {
  noWay,
  listPending: () => !discoveryState.cloudFailed && !(discoveryState.cloudChecked && discoveryState.cloudAt),
  connected: () => ({ ...connected(), slug: router.currentRoute?.params?.printer }),
  knows: knownPrinter,
  anotherLastAt,
  nameLastAt,
  pagePrinter,

  async whoIsAt (apiUrl, id) {
    const found = await askWho(apiUrl, Array.isArray(id) ? id : [String(id)])
    if (found?.verdict === 'mismatch') return { who: 'other', name: found.foundName, id: found.foundId }
    return found?.verdict === 'match' ? { who: 'this' } : { who: 'unknown', name: found?.foundName }
  },

  anotherAt (apiUrl, id) {
    // An address that cannot be read says nothing: the stop goes.
    const host = apiUrl.replace(/^https?:\/\//i, '').replace(/\/.*$/, '').toLowerCase()
    const want = idText(id)
    // As old as the nearby list may be: a printer found before the network changed says nothing about this one.
    const found = discoveryState.found.find(l => l.endpointId && lanAddresses(l).includes(host) && Date.now() - (l.health?.checkedAt ?? 0) < CLOUD_NEARBY_TTL_MS)
    if (found) return idText(found.endpointId) !== want
    const listed = freshNearby({ cloudNearby: discoveryState.cloud, cloudNearbyAt: discoveryState.cloudAt })
      .filter(c => c.localAddrs.some(a => typeof a === 'string' && a.toLowerCase() === host))
    return listed.length > 0 && !listed.some(c => idText(c.printerId) === want)
  },

  markOf (entry, make) {
    const saved = savedEntry(entry)
    if (saved && !saved.stopMark && make) store.commit('config/setStopMark', saved)
    return saved?.stopMark ?? null
  },

  saidNot (mark, id) {
    const saved = (store.state.config.instances as InstanceConfig[]).find(i => i?.stopMark === mark)
    return idTexts(saved?.notSame).includes(idText(id))
  },

  sayNot (mark, id) {
    const saved = savedEntry(mark)
    if (saved) store.dispatch('config/relocateInstance', notSameAs(saved, id))
  },

  saved () {
    const saved: unknown = store.state.config.instances
    return Array.isArray(saved) ? saved.filter(i => !!i && typeof i === 'object') : []
  },

  sameEntry (a, b) {
    const [one, two] = [savedEntry(a), savedEntry(b)]
    return !!one && one === two
  },

  namesGiven (id) {
    const is = (other: unknown) => !!other && idText(other) === idText(id)
    const names: unknown[] = [
      cloudState.printers.find(p => is(p.id))?.name,
      discoveryState.found.find(l => is(l.endpointId))?.name,
      discoveryState.cloud.find(c => is(c.printerId))?.name
    ]
    return names.filter((n): n is string => typeof n === 'string' && !!n)
  },

  nameOf (id) {
    const is = (other: unknown) => !!other && idText(other) === idText(id)
    const saved = (store.state.config.instances as InstanceConfig[]).find(i => is(i?.endpointId))
    const names = [
      saved?.ownName,
      cloudState.printers.find(p => is(p.id))?.name,
      saved?.name,
      discoveryState.found.find(l => is(l.endpointId))?.name,
      discoveryState.cloud.find(c => is(c.printerId))?.name
    ]
    // An app's name or a bare address is no name. The serial stays: two printers can share a name.
    const known = names.find(n => printerWords(n))
    if (!known) return null
    const { name, suffix } = printerNameParts(known)
    return suffix ? `${name} · ${suffix}` : name
  },

  forgetAlso ({ apiUrl, alsoBy, entry: pressed }) {
    const keeps = (i: InstanceConfig | undefined) => !!i && i.apiUrl === apiUrl && stopIdOf(i) === idText(alsoBy)
    const entry = pressed ? savedEntry(pressed) : (store.state.config.instances as InstanceConfig[]).find(keeps)
    if (entry && keeps(entry)) store.dispatch('config/relocateInstance', stopBy(entry, null))
  },

  ways (target) {
    const ways: StopWay[] = []
    // A way that cannot be built (damaged saved or remembered data) must never cost the others: each is built on its own.
    const add = (build: () => StopWay | null) => {
      try {
        const way = build()
        if (way) ways.push(way)
      } catch (error) {
        console.error('Emergency stop: a way could not be built', error)
      }
    }
    add(() => target.apiUrl && !target.moved && !isTransportApiUrl(target.apiUrl) ? { send: atItsAddress(target), address: target.apiUrl } : null)
    add(() => target.apiUrl && target.lost && !target.id && !isTransportApiUrl(target.apiUrl)
      ? { send: atLostAddress(target, target.lost as InstanceConfig), address: target.apiUrl }
      : null)
    // Beside each of those two, a connection of the stop's own to the same address, by the same rules.
    add(() => {
      const { apiUrl, moved, lost } = target
      if (!apiUrl || !socketOf(apiUrl) || isTransportApiUrl(apiUrl) || (moved && (!lost || target.id))) return null
      const send = moved ? onLine(apiUrl, true, (line, signal, report) => atLostAddress(target, lost as InstanceConfig, line)(signal, report)) : onItsOwnLine(target)
      return { send, address: apiUrl, maybe: true, line: true }
    })
    // As text from here on: every way looks its printer up by it.
    const key = String(target.id || target.alsoBy || '')
    if (!key) return ways
    // As the account and the Bluetooth link spell it.
    let id = key
    try { id = cloudState.printers.find(p => idText(p.id) === idText(key))?.id ?? key } catch { /* as the press has it */ }
    const first = ways.length
    const press: Press = { at: Date.now(), metAnother: new Set() }
    newPress()
    add(() => ({ send: overHeld(id), maybe: !heldConnection(id), open: true }))
    add(() => heldLanSession(id) ? { send: overHeldLan(id), open: true } : null)
    add(() => offersLan(id) ? { send: overNewLan(id, press) } : null)
    // Signed in, it is asked even where the list of printers does not have this one: the list may be old.
    add(() => cloudState.account || cloudRouteOpen(id) ? { send: overMuon3d(id), ...(cloudRouteOpen(id) ? {} : { maybe: true }) } : null)
    add(() => backgroundBluetoothFor(id) || wantsBluetoothFor(id)
      ? { send: overBluetooth(id), ...(backgroundBluetoothFor(id) ? {} : { maybe: true }) }
      : null)
    let others: string[] = []
    try { others = otherAddresses(target, id) } catch (error) {
      console.error('Emergency stop: other addresses could not be read', error)
      // Its own, held back above, needs no list.
      if (target.moved && target.apiUrl && !isTransportApiUrl(target.apiUrl)) others = [target.apiUrl]
    }
    for (const apiUrl of others) {
      const own = apiUrl === target.apiUrl
      // Its answer at its own address counts only once it is known who gave it.
      // One that can't say who it is, or is perhaps this one installed afresh, gets the stop at the address its entry holds,
      // not where it only once was; and never for a kept key, whose printer has stopped only by its own word (KAN-13412).
      const known = target.id && !target.lost ? press : undefined
      const proves = own && !!target.id && !target.lost
      const home = !!target.id && !target.lost && !target.apiUrl && isSavedAt(id, apiUrl)
      add(() => ({ send: atOtherAddress(id, apiUrl, proves, known, undefined, home), maybe: anotherLastAt(id, apiUrl), ...(own ? { address: apiUrl } : { asksItself: true }) }))
      add(() => socketOf(apiUrl)
        ? {
            send: onLine(apiUrl, own, (line, signal, report) => atOtherAddress(id, apiUrl, proves, known, line, home)(signal, report)),
            maybe: true,
            line: true,
            ...(own ? { address: apiUrl } : {})
          }
        : null)
    }
    add(() => ({ send: atNewlyListed(id, [...others, target.apiUrl]), maybe: true, asksItself: true }))
    return target.id ? ways : ways.map((way, i) => i < first ? way : { ...way, also: true })
  }
}
