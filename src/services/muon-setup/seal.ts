/**
 * The home Wi-Fi password, encrypted to the key the printer offers in its set-up state (KAN-12608).
 *
 * RFC 9180 HPKE, base mode, one message: X25519, HKDF-SHA256, ChaCha20-Poly1305. The envelope and its bindings are the
 * printer's (Moonraker `muon_setup/psk_seal.py`). Plain libraries, not WebCrypto: the printer's own page is http, where
 * `crypto.subtle` does not exist.
 */
import { chacha20poly1305 } from '@noble/ciphers/chacha'
import { x25519 } from '@noble/curves/ed25519'
import { expand, extract } from '@noble/hashes/hkdf'
import { sha256 } from '@noble/hashes/sha256'

export const SEAL_SUITE = 'x25519-hkdfsha256-chacha20poly1305'

/** `capabilities.psk_seal` of the set-up state. A printer without it takes the password as before. */
export interface SealKey { v: number, suite: string, kid: string, pub: string }

/** `psk_sealed`, sent instead of `psk`. */
export interface SealedSecret { v: 1, kid: string, enc: string, ct: string }

const PLAINTEXT_LEN = 64
const MAX_SECRET_LEN = 63
const RAW_FLAG = 0x80

const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text)
const concat = (...parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const part of parts) { out.set(part, at); at += part.length }
  return out
}
const EMPTY = new Uint8Array(0)
const KEM_SUITE = concat(utf8('KEM'), new Uint8Array([0x00, 0x20]))
const HPKE_SUITE = concat(utf8('HPKE'), new Uint8Array([0x00, 0x20, 0x00, 0x01, 0x00, 0x03]))

const labeledExtract = (suite: Uint8Array, salt: Uint8Array, label: string, ikm: Uint8Array): Uint8Array =>
  extract(sha256, concat(utf8('HPKE-v1'), suite, utf8(label), ikm), salt)

const labeledExpand = (suite: Uint8Array, prk: Uint8Array, label: string, info: Uint8Array, length: number): Uint8Array =>
  expand(sha256, prk, concat(new Uint8Array([length >> 8, length & 0xff]), utf8('HPKE-v1'), suite, utf8(label), info), length)

/** RFC 9180 SetupBaseS + Seal at sequence number 0. `ek` is set only by the test against the RFC's vector. */
export function hpkeSeal (
  pub: Uint8Array, info: Uint8Array, aad: Uint8Array, plain: Uint8Array,
  ek: Uint8Array = x25519.utils.randomPrivateKey()
): { enc: Uint8Array, ct: Uint8Array } {
  const enc = x25519.getPublicKey(ek)
  // Throws for a key that gives an all-zero shared secret (RFC 9180 section 7.1.4).
  const dh = x25519.getSharedSecret(ek, pub)
  const eae = labeledExtract(KEM_SUITE, EMPTY, 'eae_prk', dh)
  const shared = labeledExpand(KEM_SUITE, eae, 'shared_secret', concat(enc, pub), 32)
  const context = concat(
    new Uint8Array([0]),
    labeledExtract(HPKE_SUITE, EMPTY, 'psk_id_hash', EMPTY),
    labeledExtract(HPKE_SUITE, EMPTY, 'info_hash', info))
  const secret = labeledExtract(HPKE_SUITE, shared, 'secret', EMPTY)
  const key = labeledExpand(HPKE_SUITE, secret, 'key', context, 32)
  const nonce = labeledExpand(HPKE_SUITE, secret, 'base_nonce', context, 12)
  return { enc, ct: chacha20poly1305(key, nonce, aad).encrypt(plain) }
}

const prefixed = (raw: Uint8Array): Uint8Array => concat(new Uint8Array([raw.length]), raw)

/** Binds the envelope to the key, the field and the network it was typed for. */
export function sealAad (kid: Uint8Array, field: string, security: string, ssid: string): Uint8Array {
  return concat(new Uint8Array([1]), prefixed(kid), prefixed(utf8(field)), prefixed(utf8(security)), prefixed(utf8(ssid)))
}

/** A fixed 64 bytes, so the length of what was typed does not show. Null: it does not fit. */
function pad (psk: string): Uint8Array | null {
  const raw = /^[0-9a-f]{64}$/i.test(psk)
  const body = raw ? Uint8Array.from(psk.match(/../g)!, byte => parseInt(byte, 16)) : utf8(psk)
  if (body.length > MAX_SECRET_LEN) return null
  const out = new Uint8Array(PLAINTEXT_LEN)
  out[0] = body.length | (raw ? RAW_FLAG : 0)
  out.set(body, 1)
  return out
}

const fromB64 = (text: string): Uint8Array =>
  Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))
const toB64 = (raw: Uint8Array): string =>
  btoa(String.fromCharCode(...raw)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

/**
 * The Wi-Fi join's `psk`, encrypted. Null when this printer's offer is not one this page speaks, or the password does
 * not fit the envelope: the caller then sends the request as it was.
 */
export function sealPsk (offer: SealKey | null | undefined, psk: string, security: string, ssid: string): SealedSecret | null {
  if (offer?.v !== 1 || offer.suite !== SEAL_SUITE) return null
  const plain = pad(psk)
  if (!plain) return null
  try {
    const kid = fromB64(offer.kid)
    const { enc, ct } = hpkeSeal(fromB64(offer.pub), utf8('muon-setup-psk-v1'), sealAad(kid, 'psk', security, ssid), plain)
    return { v: 1, kid: offer.kid, enc: toB64(enc), ct: toB64(ct) }
  } catch {
    return null
  }
}
