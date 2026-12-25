/**
 * Every way an emergency stop can reach a printer besides Control's open socket (KAN-12607), for emergency-stop.ts, which
 * sends it over all of them at once and takes the first answer.
 *
 * Imported by App.vue, never lazily: a chunk that has to be fetched when the connection is down may be on the printer.
 *
 * No sign-in goes anywhere new. The address Control has open gets what its own HTTP client already sends there (sign-in.ts); any other
 * address gets a bare request, which the printer takes from someone nearby (LAN_GATE_CONTRACT section 11) or refuses.
 */
import { namedLast, noteAnotherThere, noteSeen, seenThere, useAliases } from './connection-proof'
import { signInFor } from './sign-in'
import { normalId } from '@/services/muon-cloud/ids'
import { wtStopUrl } from '@/services/muon-cloud/wt'
import store from '@/store'
import router from '@/router'
import { httpClientActions } from '@/api/httpClientActions'
import type { InstanceConfig } from '@/store/config/types'
import { printerTransportBinding } from '@/services/managed-session/httpTransportBinding'
import { accessForStop, cloudState, heldConnection } from '@/services/muon-cloud/state'
import { discoveryState, lanFetch, localNetworkPermission, refreshCloudNearby } from '@/services/muon-cloud/discovery'
import { localSession } from '@/services/muon-cloud/local-session'
import { deferred } from '@/services/muon-cloud/deferred-open'
import { cloudRouteOpen } from '@/services/muon-cloud/endpoint-hooks'
import { compareIdentity, verifyLocalIdentity } from '@/services/muon-cloud/identity-check'
import { postOnce } from '@/services/muon-cloud/iroh'
import { dialLanPrinter, heldLanId, heldLanSession, realWtDeps, wtTargetById, wtTargetFor } from '@/services/muon-cloud/wt-route'
import { knownAddresses } from '@/services/muon-cloud/known-addresses'
import { lnaSupported, plainUrl, provesItself } from '@/services/muon-cloud/ways-in'
import { secureNameOf } from '@/services/secure-origin/hosted'
import { isManagedApiUrl, isTransportApiUrl, isWebTransportApiUrl } from '@/services/muon-cloud/origin'
import { backgroundBluetoothFor, wantsBluetoothFor } from '@/services/muon-ble/link'
import { savedName } from '@/services/muon-cloud/directory'
import { isActiveSlug, isForeignSlug, plainHostsOnPage, resolveSlug, unsavedFor } from '@/services/printer-pages'
import { NO_NAME, stopName, type StopAnswer, type StopRoutes, type StopTarget, type StopWay } from './emergency-stop'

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

function atItsAddress (target: StopTarget): Send {
  return async (signal, report) => {
    // Sent, unless the browser is known to shut this request in. Not waited for: the send goes now.
    if (location.protocol !== 'https:' || !/^http:/i.test(target.apiUrl)) report?.sent()
    else shutByBrowser().then(shut => { if (!shut) report?.sent() })
    // The page's client goes to the address the page has: asked before each try, as the page may have moved on.
    const stillHere = () => httpClientActions.defaults.baseURL === target.apiUrl && !printerTransportBinding.remote
    if (target.store && stillHere()) {
      let answer = await overOpenClient(signal, true)
      // The sign-in may only have run out: once more, with a fresh one.
      if (answer === 'refused' && stillHere() && httpClientActions.defaults.headers.common.Authorization) answer = await overOpenClient(signal, false)
      if (answer !== 'refused') return answer
    }
    return bare(target.apiUrl, signal)
  }
}

/** The managed connection Control already holds to it, over Bluetooth or Muon3D, whichever it is on. */
function overHeld (id: string): Send {
  return async (signal, report) => {
    const transport = await heldConnection(id)
    if (!transport || signal.aborted || report?.needless?.()) return 'lost'
    return readResponse(await transport.fetch(STOP_PATH, { method: 'POST', signal }, undefined, report?.sent))
  }
}

/** A connection of its own through Muon3D: the held one may be on Bluetooth, dead, or waiting out its backoff. */
function overMuon3d (id: string): Send {
  return async (signal, report) => {
    const grant = await accessForStop(id, signal)
    return readResponse(await postOnce(grant.relay_url, id, 'cloud', STOP_PATH, signal, report?.sent, report?.needless))
  }
}

/** The WebTransport session Control holds to it (KAN-9628). */
function overHeldLan (id: string): Send {
  return async (signal, report) => {
    const transport = heldLanSession(id)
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
function overNewLan (id: string): Send {
  return async (signal, report) => {
    const target = stopWtTarget(id)
    // A stop raises no browser question: the other ways go at once all the same.
    if (!target || ['prompt', 'denied'].includes(await localNetworkPermission())) return 'lost'
    // A session Control holds spends tries of its own when it redials: they come out of the ordinary path's share.
    const tries = STOP_DIAL_GAPS_MS.length + (heldLanSession(id) ? 0 : 1)
    let left = STOP_DIALS_IN_ALL
    let refused = false
    let done = false
    /** Sends of this way still waiting for their answer. */
    let out = 0
    let finish!: (answer: StopAnswer) => void
    const answered = new Promise<StopAnswer>(resolve => { finish = resolve })

    const once = async (addr: string, urlFor?: typeof wtStopUrl): Promise<StopAnswer> => {
      // Each fresh session is bound to this printer before any request: the browser accepts only the certificate pinned for
      // this printer id, and the session then checks the printer's own id. A different printer at the same address never
      // receives the stop. No pinned certificate means no dial.
      const session = await dialLanPrinter(id, { ...target, addrs: [addr] }, realWtDeps, { probe: false, urlFor })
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
        if (done || signal.aborted) return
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

/** Where to dial it over WebTransport: as for connecting, or a locked printer's way kept for the stop (KAN-12749). */
function stopWtTarget (id: string) {
  const listed = discoveryState.cloud.find(p => p.printerId.toLowerCase() === id.toLowerCase())
  // With no certificate pinned for it nothing is dialled: there would be nothing to know the printer by.
  return [wtTargetById(id), wtTargetFor(listed?.stopAt)].find(target => !!target?.wt.cert_hashes?.length) ?? null
}

/** Whether the list offers that way. Never a reason for the other ways not to be sent. */
function offersLan (id: string): boolean {
  try {
    return !!stopWtTarget(id)
  } catch {
    return false
  }
}

/** The Bluetooth link that stays up beside another route (KAN-10442). The link is kept by, and dialled to, this id's key. */
function overBackgroundBluetooth (id: string): Send {
  return async (signal, report) => {
    if (!backgroundBluetoothFor(id) || !cloudState.config) return 'lost'
    return readResponse(await postOnce(cloudState.config.relay_url, id, 'bluetooth', STOP_PATH, signal, report?.sent, report?.needless))
  }
}

/**
 * An address it is known by that Control does not have open. Only a printer that says it is this one is stopped there, never
 * one that says nothing. Not tried where the browser would block it or ask the person first.
 * On purpose, with a known id: no stop goes to such an address before it has said who is there, and none once another way
 * has confirmed exactly this printer, because an address that has not said may be another printer's. "The first stop
 * always goes out" is about the open connection and an entry without an id, not about this way.
 * One exception, at the `own` address of a printer saved there that nothing shows alive: an id nobody here knows may be
 * this printer, installed afresh. It gets the stop, as on the printer's own page, and is never called stopped
 * (emergency-stop.ts).
 */
function atOtherAddress (id: string, apiUrl: string, own = false): Send {
  return async (signal, report) => {
    if (location.protocol === 'https:' && !/^https:/i.test(apiUrl) && await localNetworkPermission() !== 'granted') return 'lost'
    const signIn = signInFor(apiUrl)
    const who = await verifyLocalIdentity(apiUrl, [id], WHO_MS, signIn)
    // At the printer's own address, one that answers that it can't say who it is gets the stop all the same: it is then
    // reported as not confirmed. Silence, or another printer's answer, does not.
    const cannot = own && who.verdict === 'unknown' && !!who.cannot
    if (who.verdict === 'match') noteSeen(id, apiUrl)
    if (who.verdict === 'mismatch') noteAnotherThere(apiUrl, who.foundId)
    const afresh = own && who.verdict === 'mismatch' && !knownPrinter(who.foundId) && savedAt(id, apiUrl) && !await shownAlive(id)
    // Silent or locked, where this printer was seen earlier and no other since: sent once the question has had its
    // time (WHO_MS), and never counted as stopped.
    const blind = !cannot && (who.verdict === 'unknown' || who.verdict === 'refused') && (seenThere(id, apiUrl) || (own && afreshLastAt(id, apiUrl) && !await shownAlive(id)))
    // Refused at its door by an address that has not proved itself: nothing is sent, and it is not the printer's refusal.
    if (own && who.verdict === 'refused' && !blind && !signal.aborted) report?.shut?.()
    if ((who.verdict !== 'match' && !cannot && !blind && !afresh) || signal.aborted || report?.needless?.()) return 'lost'
    report?.sent()
    const answer = await bare(apiUrl, signal, signIn)
    if (!blind || answer !== 'stopped') return answer
    report?.unsure?.(apiUrl)
    return 'lost'
  }
}

/**
 * Every address Muon3D's nearby list has for it now, a locked printer's too (KAN-12781). Never a reason for the other
 * ways not to be sent.
 */
function listedAddresses (id: string): string[] {
  try {
    const listed = discoveryState.cloud.find(p => p.printerId.toLowerCase() === id.toLowerCase())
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

/** The answer of whichever stops it, at once; else the last to come in. */
function firstStopped (sends: Array<Promise<StopAnswer>>): Promise<StopAnswer> {
  return new Promise(resolve => {
    let left = sends.length
    if (!left) resolve('lost')
    for (const send of sends) send.then(answer => { if (answer === 'stopped' || !--left) resolve(answer) })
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
    return firstStopped(fresh.map(url => atOtherAddress(id, url)(signal, report).catch((): StopAnswer => 'lost')))
  }
}

function otherAddresses (target: StopTarget, id: string): string[] {
  const saved = ((store.getters['config/getInstances'] ?? []) as InstanceConfig[])
    .filter(i => savedText(i.endpointId)?.toLowerCase() === id.toLowerCase() && !!savedText(i.apiUrl))
    .map(i => i.apiUrl)
  const known = knownAddresses(id).map(host => `http://${host.includes(':') ? `[${host}]` : host}`)
  const all = [...new Set([...saved, ...known, ...listedAddresses(id), ...pageAddresses(id)])].filter(url => url && url !== target.apiUrl)
  // Its own address, held back above: only once it proves itself.
  if (target.moved && target.apiUrl) all.push(target.apiUrl)
  return all.filter(url => !isTransportApiUrl(url))
}

/**
 * Whether `id` is a printer this browser has saved or this account holds. One that is neither, at the address of a saved
 * printer, may be that printer installed afresh, which gives it a new id.
 */
export function knownPrinter (id: string): boolean {
  const same = (other: unknown) => typeof other === 'string' && other.toLowerCase() === id.toLowerCase()
  const saved: unknown = store.state.config.instances
  return (Array.isArray(saved) && saved.some(i => same(i?.endpointId))) || cloudState.printers.some(p => same(p?.id))
}

/** Each saved entry's id and address. A damaged list has none. */
function savedPlaces (): Array<{ id: string | undefined, at: URL }> {
  const saved: unknown = store.state.config.instances
  return (Array.isArray(saved) ? saved : []).flatMap(i => {
    try { return [{ id: savedText(i.endpointId)?.toLowerCase(), at: new URL(i.apiUrl) }] } catch { return [] }
  })
}

/** Whether the printer `id` is saved here at this very address. One only heard of nearby has the id it was heard with. */
function savedAt (id: string, apiUrl: string): boolean {
  try {
    const { host } = new URL(apiUrl)
    return savedPlaces().some(p => p.id === id.toLowerCase() && p.at.host === host)
  } catch {
    return false
  }
}

/**
 * Whether anything shows the printer `id` alive under that id: then another id at its address is not this one installed
 * afresh, whose old id answers nowhere. In doubt it is alive, and nothing is sent to the other one.
 */
async function shownAlive (id: string): Promise<boolean> {
  const same = (other: unknown) => typeof other === 'string' && other.toLowerCase() === id.toLowerCase()
  try {
    return cloudState.printers.some(p => same(p?.id) && p.online) ||
      Object.entries(cloudState.status ?? {}).some(([key, status]) => same(key) && !!status?.reachable) ||
      discoveryState.cloud.some(p => same(p?.printerId)) || (discoveryState.found ?? []).some(p => same(p?.endpointId)) ||
      !!heldLanSession(id) || backgroundBluetoothFor(id) ||
      // Held already, not one that is still being made.
      !!await Promise.race([heldConnection(id), Promise.resolve(null)])
  } catch {
    return true
  }
}

/** The id last named where the printer `id` is saved is one nobody here knows: that may be it, installed afresh. */
function afreshLastAt (id: string, apiUrl: string): boolean {
  const there = namedLast(apiUrl)
  return !!there && there !== id.toLowerCase() && !knownPrinter(there) && savedAt(id, apiUrl)
}

/**
 * Whether the last printer that named itself at `apiUrl` is another one than `id`, and known here (KAN-13648): then the
 * stop asks that address first. Not where it is the printer the page shows (`onPage`), nor at an address that is its own
 * proof, such as the one that served this page. Not where that printer is saved at another port of the same machine: the
 * note is by machine, and says nothing of this port.
 */
export function anotherLastAt (id: string, apiUrl: string, onPage?: string): boolean {
  const there = namedLast(apiUrl)
  if (!there || there === id.toLowerCase() || there === onPage || !knownPrinter(there) || provesItself(apiUrl)) return false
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
  const name = stopName((saved && nameOf(saved)) || cloudState.printers.find(p => p.id.toLowerCase() === there)?.name)
  return name === NO_NAME ? '' : name
}

/** A saved value as text. A damaged entry is read before the first send, so nothing here may throw. */
const savedText = (value: unknown) => typeof value === 'string' ? value : null
function nameOf (entry: InstanceConfig): string | undefined {
  try { return savedName(entry) } catch { return undefined }
}

/**
 * The printer Control is connected to, from the connection and nothing else. `activePrinterId` is the last printer
 * opened through Muon3D: it is kept in storage, a page on a local printer never clears it, and it names the open printer only
 * while Control really is on that route. A local printer is the entry saved at the address that is open, not whichever entry
 * is marked active.
 */
function connected (): { id: string | null, savedName?: string } {
  const apiUrl = store.state.config.apiUrl
  if (isWebTransportApiUrl(apiUrl)) {
    const live = localSession.instance?.apiUrl === apiUrl ? localSession.instance : null
    // With nothing else left to say which printer, the session Control still holds does.
    return { id: savedText(live?.endpointId) ?? heldLanId(), savedName: live ? nameOf(live) : undefined }
  }
  if (isManagedApiUrl(apiUrl)) return { id: printerTransportBinding.remote ? cloudState.activePrinterId : null }
  const here = (store.state.config.instances as InstanceConfig[]).filter(i => i?.apiUrl === apiUrl)
  // Two printers can be saved at one address (KAN-9809): the open one is marked, and with no mark it is not guessed.
  const open = here.length > 1 ? here.find(i => i.active) : here[0]
  const live = localSession.instance
  if (live?.apiUrl !== apiUrl) return { id: savedText(open?.endpointId), savedName: open && nameOf(open) }
  // Opened by its address alone, it is whichever printer answered there and said who it is. Never the id of the entry saved at
  // that address: opening an address marks that entry active whichever printer it names.
  return { id: savedText(live.endpointId) ?? live.learnedId ?? null, savedName: nameOf(live) }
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
  const name = shownName !== NO_NAME ? shownName : stopName((store.state.config.instances as InstanceConfig[] | undefined)?.find(i => i?.apiUrl === refused.apiUrl)?.name)
  // Only an id the refusal itself carries: one held over from another connection may be another printer's.
  const id = refused.printerId || refused.reportedId || null
  // With no id yet, it may still be learned while the press lasts (ConnectingScreen).
  const lateId = () => localSession.refused?.apiUrl === refused.apiUrl ? localSession.refused.printerId || localSession.refused.reportedId || null : null
  return { id, apiUrl: refused.apiUrl, name, store: store as unknown as StopTarget['store'], openAddress: true, ...(id ? {} : { lateId }) }
}

/** The page's printer while Control is not on it yet: its own way in, never the printer Control was on before. */
function pagePrinter (): StopTarget | null | undefined {
  const slug = router.currentRoute?.params?.printer
  if (!slug) return refusedPrinter() ?? deferredPrinter()
  if (isForeignSlug(slug)) return null
  if (isActiveSlug(slug) && (!isManagedApiUrl(store.state.config.apiUrl) || connected().id)) return refusedPrinter()
  const printer = resolveSlug(slug)
  // A printer only the service's list knows: the stop knows it as soon as the list has named it, unless two share the name.
  if (!printer) {
    const p = unsavedFor(slug)
    return p ? { id: p.id, apiUrl: p.secureName ? `https://${p.secureName}` : '', name: stopName(p.name), store: store as unknown as StopTarget['store'] } : null
  }
  if (printer.kind !== 'cloud' && printer.kind !== 'local') return null
  const id = printer.kind === 'cloud' ? printer.printerId : savedText(printer.instance.endpointId)
  // With an id, a saved address is one to check first (otherAddresses). Without one, the address is all there is.
  return { id, apiUrl: id || printer.kind === 'cloud' ? '' : printer.instance.apiUrl, name: stopName(slug), store: store as unknown as StopTarget['store'] }
}

/**
 * The page's own printer, asked with the sign-in its stop carries, so a locked one can say who it is. Null when this
 * is not that printer's address, or it did not say.
 */
async function signedInWho (apiUrl: string, id: string) {
  if (httpClientActions.defaults.baseURL !== apiUrl || printerTransportBinding.remote) return null
  const ask = (urgent: boolean) => httpClientActions.get('/server/muon/identity', { urgent, withAuth: false, validateStatus: () => true, timeout: WHO_MS })
  try {
    let response = await ask(true)
    // The sign-in may only have run out, as for the stop itself.
    if ([401, 403].includes(response.status) && httpClientActions.defaults.baseURL === apiUrl && !printerTransportBinding.remote &&
      httpClientActions.defaults.headers.common.Authorization) response = await ask(false)
    if (response.status !== 200) return null
    const body = response.data as { result?: unknown } | undefined
    const found = compareIdentity(body?.result ?? body, [id])
    return found.verdict === 'unknown' ? null : found
  } catch {
    return null
  }
}

/**
 * Both questions at once, within WHO_MS in all: the first that names a printer counts, so one that says nothing never
 * holds the other up.
 */
function askWho (apiUrl: string, id: string) {
  type Named = Awaited<ReturnType<typeof signedInWho>>
  return new Promise<Named>(resolve => {
    let left = 2
    const done = (found: Named) => {
      clearTimeout(timer)
      resolve(found)
    }
    const timer = setTimeout(done, WHO_MS, null)
    const take = (found: Named) => {
      left -= 1
      if (found?.verdict === 'match' || found?.verdict === 'mismatch') done(found)
      else if (!left) done(null)
    }
    signedInWho(apiUrl, id).then(take, () => take(null))
    verifyLocalIdentity(apiUrl, [id], WHO_MS).then(take as (found: unknown) => void, () => take(null))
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

export const stopRoutes: StopRoutes = {
  connected: () => ({ ...connected(), slug: router.currentRoute?.params?.printer }),
  knows: knownPrinter,
  anotherLastAt,
  nameLastAt,
  pagePrinter,

  async whoIsAt (apiUrl, id) {
    const found = await askWho(apiUrl, id)
    if (found?.verdict === 'mismatch') return { who: 'other', name: found.foundName, id: found.foundId }
    return { who: found ? 'this' : 'unknown' }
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
    if (!target.id) return ways
    // As the account and the Bluetooth link spell it.
    let id = target.id
    try { id = cloudState.printers.find(p => p.id.toLowerCase() === target.id!.toLowerCase())?.id ?? target.id } catch { /* as the press has it */ }
    add(() => ({ send: overHeld(id), maybe: !heldConnection(id) }))
    add(() => heldLanSession(id) ? { send: overHeldLan(id) } : null)
    add(() => offersLan(id) ? { send: overNewLan(id) } : null)
    add(() => cloudRouteOpen(id) ? { send: overMuon3d(id) } : null)
    add(() => backgroundBluetoothFor(id) && !wantsBluetoothFor(id) ? { send: overBackgroundBluetooth(id) } : null)
    let others: string[] = []
    try { others = otherAddresses(target, id) } catch (error) {
      console.error('Emergency stop: other addresses could not be read', error)
      // Its own, held back above, needs no list.
      if (target.moved && target.apiUrl && !isTransportApiUrl(target.apiUrl)) others = [target.apiUrl]
    }
    for (const apiUrl of others) {
      const own = apiUrl === target.apiUrl
      // Its answer at its own address counts only once it is known who gave it.
      add(() => ({ send: atOtherAddress(id, apiUrl, own), maybe: anotherLastAt(id, apiUrl), ...(own ? { address: apiUrl } : {}) }))
    }
    add(() => ({ send: atNewlyListed(id, [...others, target.apiUrl]), maybe: true }))
    return ways
  }
}
