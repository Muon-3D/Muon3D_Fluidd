import { isManagedApiUrl } from '@/services/muon-cloud/origin'

/**
 * KAN-12442: someone the printer refused may still stop it when they are next to it and the owner leaves "Anyone
 * nearby can emergency-stop" on. The gate (LAN_GATE_CONTRACT section 11) answers one question for such a caller:
 * would a stop with no session be served from here, right now. Nothing else about the printer is read.
 */
const ASK_MS = 4000
const STOP_MS = 8000

function clean (apiUrl: string) {
  return apiUrl.replace(/\/+$/, '')
}

async function call (url: string, init: RequestInit, ms: number): Promise<Response> {
  const abort = new AbortController()
  const timer = setTimeout(() => abort.abort(), ms)
  try {
    return await fetch(url, { ...init, credentials: 'omit', cache: 'no-store', signal: abort.signal })
  } finally {
    clearTimeout(timer)
  }
}

/**
 * True only when the printer itself said so (`nearby_estop: true` in its anonymous session status). A cloud printer is
 * never nearby. Any failure, an older printer without the field, or anything but a literal `true` is false: the stop
 * is shown on the printer's word and never on a guess.
 */
export async function nearbyStopOffered (apiUrl: string): Promise<boolean> {
  if (!apiUrl || isManagedApiUrl(apiUrl)) return false
  try {
    const response = await call(`${clean(apiUrl)}/muon/session`, { method: 'GET' }, ASK_MS)
    if (!response.ok) return false
    const body = await response.json() as { nearby_estop?: unknown } | null
    return body?.nearby_estop === true
  } catch {
    return false
  }
}

/** Sends the stop with no sign-in, as the gate allows for someone nearby. Resolves true when the printer accepted it. */
export async function sendNearbyStop (apiUrl: string): Promise<boolean> {
  if (!apiUrl || isManagedApiUrl(apiUrl)) return false
  try {
    const response = await call(`${clean(apiUrl)}/printer/emergency_stop`, { method: 'POST' }, STOP_MS)
    return response.ok
  } catch {
    return false
  }
}
