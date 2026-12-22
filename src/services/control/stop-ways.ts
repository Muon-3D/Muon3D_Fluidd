/**
 * Every way an emergency stop can reach a printer besides Control's open socket (KAN-12607), for emergency-stop.ts, which
 * sends it over all of them at once and takes the first answer.
 *
 * Imported by App.vue, never lazily: a chunk that has to be fetched when the connection is down may be on the printer.
 *
 * No sign-in goes anywhere new. The address Control has open gets what its own HTTP client already sends there; any other
 * address gets a bare request, which the printer takes from someone nearby (LAN_GATE_CONTRACT section 11) or refuses.
 */
import store from '@/store'
import { httpClientActions } from '@/api/httpClientActions'
import type { InstanceConfig } from '@/store/config/types'
import { printerTransportBinding } from '@/services/managed-session/httpTransportBinding'
import { accessForStop, cloudState, heldConnection } from '@/services/muon-cloud/state'
import { lanFetch, localNetworkPermission } from '@/services/muon-cloud/discovery'
import { cloudRouteOpen } from '@/services/muon-cloud/endpoint-hooks'
import { verifyLocalIdentity } from '@/services/muon-cloud/identity-check'
import { postOnce } from '@/services/muon-cloud/iroh'
import { knownAddresses } from '@/services/muon-cloud/known-addresses'
import { isManagedApiUrl } from '@/services/muon-cloud/origin'
import { backgroundBluetoothFor, wantsBluetoothFor } from '@/services/muon-ble/link'
import type { StopAnswer, StopRoutes, StopTarget, StopWay } from './emergency-stop'

const STOP_PATH = '/printer/emergency_stop'
/** How long a printer at another address may take to say who it is. */
const WHO_MS = 1500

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

/** With no sign-in at all. */
async function bare (apiUrl: string, signal: AbortSignal): Promise<StopAnswer> {
  return readResponse(await lanFetch(`${apiUrl.replace(/\/+$/, '')}${STOP_PATH}`, {
    method: 'POST', credentials: 'omit', cache: 'no-store', redirect: 'error', signal
  }))
}

function atItsAddress (target: StopTarget): StopWay {
  return async signal => {
    if (target.store && httpClientActions.defaults.baseURL === target.apiUrl && !printerTransportBinding.remote) {
      let answer = await overOpenClient(signal, true)
      // The sign-in may only have run out: once more, with a fresh one.
      if (answer === 'refused' && httpClientActions.defaults.headers.common.Authorization) answer = await overOpenClient(signal, false)
      if (answer !== 'refused') return answer
    }
    return bare(target.apiUrl, signal)
  }
}

/** The managed connection Control already holds to it, over Bluetooth or Muon3D, whichever it is on. */
function overHeld (id: string): StopWay {
  return async signal => {
    const transport = await heldConnection(id)
    if (!transport || signal.aborted) return 'lost'
    return readResponse(await transport.fetch(STOP_PATH, { method: 'POST', signal }))
  }
}

/** A connection of its own through Muon3D: the held one may be on Bluetooth, dead, or waiting out its backoff. */
function overMuon3d (id: string): StopWay {
  return async signal => {
    const grant = await accessForStop(id, signal)
    return readResponse(await postOnce(grant.relay_url, id, 'cloud', STOP_PATH, signal))
  }
}

/** The Bluetooth link that stays up beside another route (KAN-10442). */
function overBackgroundBluetooth (id: string): StopWay {
  return async signal => backgroundBluetoothFor(id) && cloudState.config
    ? readResponse(await postOnce(cloudState.config.relay_url, id, 'bluetooth', STOP_PATH, signal))
    : 'lost'
}

/**
 * Another address it is known by. An address is not an identity (KAN-9809): only a printer that says it is this one is
 * stopped, never one that says nothing. Not tried where the browser would block it or ask the person first.
 */
function atOtherAddress (id: string, apiUrl: string): StopWay {
  return async signal => {
    if (location.protocol === 'https:' && !/^https:/i.test(apiUrl) && await localNetworkPermission() !== 'granted') return 'lost'
    const who = await verifyLocalIdentity(apiUrl, [id], WHO_MS)
    if (who.verdict !== 'match' || signal.aborted) return 'lost'
    return bare(apiUrl, signal)
  }
}

function otherAddresses (target: StopTarget, id: string): string[] {
  const saved = ((store.getters['config/getInstances'] ?? []) as InstanceConfig[])
    .filter(i => i.endpointId?.toLowerCase() === id.toLowerCase())
    .map(i => i.apiUrl)
  const known = knownAddresses(id).map(host => `http://${host.includes(':') ? `[${host}]` : host}`)
  return [...new Set([...saved, ...known])].filter(url => url && url !== target.apiUrl && !isManagedApiUrl(url))
}

export const stopRoutes: StopRoutes = {
  managedId: () => cloudState.activePrinterId,

  ways (target) {
    const ways: StopWay[] = []
    if (target.apiUrl && !isManagedApiUrl(target.apiUrl)) ways.push(atItsAddress(target))
    if (!target.id) return ways
    // As the account and the Bluetooth link spell it.
    const id = cloudState.printers.find(p => p.id.toLowerCase() === target.id!.toLowerCase())?.id ?? target.id
    ways.push(overHeld(id))
    if (cloudRouteOpen(id)) ways.push(overMuon3d(id))
    if (backgroundBluetoothFor(id) && !wantsBluetoothFor(id)) ways.push(overBackgroundBluetooth(id))
    for (const apiUrl of otherAddresses(target, id)) ways.push(atOtherAddress(id, apiUrl))
    return ways
  }
}
