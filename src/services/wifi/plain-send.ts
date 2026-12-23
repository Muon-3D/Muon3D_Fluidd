/**
 * Sending a Wi-Fi password over a connection that is not encrypted (KAN-12698).
 *
 * Control used to refuse it. Jack's rule: ask, in plain words, and let the person decide. The yes covers one send and is
 * never kept. Nothing else changes: every other secret still never goes to a plain address (printer-credentials.ts),
 * and this request carries no sign-in, follows no redirect and reaches only the address it was asked about.
 */
import { lanFetch } from '@/services/muon-cloud/discovery'
import { blocksForeignHttp } from '@/util/browser-family'

export const PLAIN_SEND_TITLE = 'Send the Wi-Fi password without encryption?'
export const plainSendText = (printer: string): string =>
  `This connection to ${printer} isn't encrypted. Someone on this network could read the Wi-Fi password.`
export const PLAIN_SEND_ANYWAY = 'Send anyway'
export const PLAIN_SEND_BLOCKED = "This browser won't send it over this connection. Use Chrome or Edge on a computer, or the printer's own screen."
export const unconfirmedText = (printer: string): string => `Control couldn't confirm this is ${printer}.`
/**
 * On the page of a printer's own, open Wi-Fi (KAN-13103), asked once before a password. `sealed`: it goes encrypted to
 * the printer's key, so nobody listening reads it, but a lookalike could be the one that served this page.
 */
export const ownWifiText = (printer: string, sealed: boolean): string => sealed
  ? `Somebody nearby could pretend to be ${printer} and get this password. Send it anyway?`
  : 'Somebody nearby could read this password. Send it anyway?'
export const OWN_WIFI_TITLE = 'Send the Wi-Fi password?'
/** The two safer ways beside "Send anyway", and what each one means. */
export const OWN_WIFI_WAYS: EncryptedWay[] = [{ id: 'app', label: 'In the app' }, { id: 'printer', label: 'At the printer' }]
export const ownWifiWayText = (way: string, printer: string): string => way === 'app'
  ? `Leave this page and open the app: it finds ${printer}.`
  : `Type the password on ${printer}'s screen. This page follows along.`
export const USE_BLUETOOTH = 'Use Bluetooth instead'
export const USE_SECURE_ADDRESS = 'Use the secure address instead'

/** An encrypted way to the same printer that is there right now. */
export interface EncryptedWay {
  id: string
  label: string
}

/**
 * Whether what is sent to `url` can be read on the network, whatever the page: the printer's own http page too
 * (KAN-12698). `plainAddress` keeps its narrower meaning for every other secret.
 */
export function unencrypted (url: string | null | undefined, page: Pick<Location, 'href'> = globalThis.location): boolean {
  if (!url) return false
  try {
    const target = new URL(url, page?.href)
    return ['http:', 'ws:'].includes(target.protocol) && !['localhost', '127.0.0.1', '[::1]'].includes(target.hostname)
  } catch {
    return false
  }
}

/** Safari and Firefox never let an https page send to a plain address: asking "send anyway?" there would be a pretence. */
export const browserForbidsPlain = (): boolean => blocksForeignHttp()

/** A failed plain send, in the shape the Wi-Fi card reads an Aux API error in. It never holds the request or its body. */
function failure (message: string, extra: Record<string, unknown>): Error {
  return Object.assign(new Error(message), extra)
}

/** What the printer answered, dropped whole if it repeats the password back. */
function withoutSecret (data: unknown, secret: string): unknown {
  return secret && JSON.stringify(data ?? null).includes(JSON.stringify(secret).slice(1, -1)) ? {} : data
}

/**
 * One POST of `body` to a plain `url`, the one the person just said yes to. Resolves like the Aux client
 * (`{ data, status }`, Moonraker's `result` unwrapped).
 */
export async function postPlain (url: string, body: { password?: string }): Promise<{ data: any, status: number }> {
  let response: Response
  try {
    response = await lanFetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      credentials: 'omit',
      redirect: 'error',
      cache: 'no-store',
      referrerPolicy: 'no-referrer'
    })
  } catch {
    throw failure('Network Error', { code: 'ERR_NETWORK' })
  }
  const json = withoutSecret(await response.json().catch(() => null), body.password ?? '') as any
  if (!response.ok) {
    throw failure(`Request failed with status code ${response.status}`, { response: { status: response.status, data: json } })
  }
  return { data: json && typeof json === 'object' && 'result' in json ? json.result : json, status: response.status }
}
