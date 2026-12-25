/**
 * The printer's WebTransport listener, as the Muon3D service reports it on `/v1/links/nearby` (KAN-9628).
 *
 * An https page may reach a printer on its LAN over WebTransport to `https://<private IPv4>:<port>/muon/wt/1`, with
 * the printer's self-signed certificate pinned by hash (`serverCertificateHashes`), so no DNS name is involved. The
 * hashes come from the service, which the printer reported them to; they are the only thing this page trusts.
 *
 * Imports nothing, so discovery and the transport can both use it.
 */
export interface WtNearby {
  port: number;
  /** Standard base64 SHA-256 of the certificate DER: the current one and the next. */
  cert_hashes: string[];
}

/** The path of a WebTransport session on the printer. */
export const WT_PATH = '/muon/wt/1'

/** At most this many hashes are read (the printer sends current and next). */
export const WT_MAX_HASHES = 4

/** 32 bytes in standard base64: 43 characters and one pad. */
const HASH = /^[A-Za-z0-9+/]{43}=$/

/**
 * A `wt` value from the service, checked strictly: a port in 1..65535 and one to four hashes of exactly 44 base64
 * characters. Anything else, even one bad hash among good ones, is dropped whole: a route we are unsure of is not tried.
 */
export function parseWt (raw: unknown): WtNearby | null {
  if (!raw || typeof raw !== 'object') return null
  const { port, cert_hashes: hashes } = raw as { port?: unknown, cert_hashes?: unknown }
  if (typeof port !== 'number' || !Number.isInteger(port) || port < 1 || port > 65535) return null
  if (!Array.isArray(hashes) || hashes.length < 1 || hashes.length > WT_MAX_HASHES) return null
  if (!hashes.every(h => typeof h === 'string' && h.length === 44 && HASH.test(h))) return null
  return { port, cert_hashes: [...hashes] }
}

/** Standard base64 to bytes. */
export function b64ToBytes (b64: string): Uint8Array {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

/**
 * A private IPv4 address (10/8, 172.16/12, 192.168/16) or one of a provider's shared range (100.64/10, KAN-13413), which a
 * network may hand out and which the printer takes as local too. Dotted, no leading zeros. The only host a WT session dials.
 */
export function isPrivateIpv4 (a: unknown): a is string {
  if (typeof a !== 'string') return false
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(a)
  if (!m) return false
  if (m.slice(1).some(x => Number(x) > 255 || (x.length > 1 && x.startsWith('0')))) return false
  const [o1, o2] = m.slice(1).map(Number)
  return o1 === 10 || (o1 === 172 && o2 >= 16 && o2 <= 31) || (o1 === 192 && o2 === 168) || (o1 === 100 && o2 >= 64 && o2 <= 127)
}

/** `https://<ip>:<port>/muon/wt/1`, or null for an address that is not a private IPv4. */
export function wtUrl (addr: string, port: number): string | null {
  return isPrivateIpv4(addr) ? `https://${addr}:${port}${WT_PATH}` : null
}

/**
 * KAN-12853: the path for an emergency stop's own session, with places no ordinary session can take. It serves the
 * stop and nothing else. A printer from before it refuses it, so it is never the only way asked.
 */
export function wtStopUrl (addr: string, port: number): string | null {
  const url = wtUrl(addr, port)
  return url && `${url}/stop`
}
