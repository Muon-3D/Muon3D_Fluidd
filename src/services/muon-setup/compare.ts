/**
 * The eight characters a person compares: the same on this page and on the printer's screen only when the two are really
 * connected to each other. The printer says with `capabilities.compare_required` that its screen shows these and no others.
 *
 * Both sides make up a number. The printer first sends a hash of its own, so neither can choose a number to fit the other's,
 * and the characters are made from the printer's key, both numbers and, over Bluetooth, the ids of the two ends. This page
 * has to be the one that sets the printer up before it may ask.
 */
import type { SetupError } from './types'

export const COMPARE_VERSION = 1

const LABEL = 'muon-setup-compare-v1'
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

interface CompareAnswer { ok?: boolean, error?: SetupError | null, id?: string, kid?: string, pub?: string, commit?: string, number?: string }

export type Compared =
  | { ok: true, code: string }
  /**
   * `unavailable`: this printer cannot do it on this way. `changed`: the printer's second answer does not fit its first.
   * `refused`: it did not let this page. `lost`: no answer.
   */
  | { ok: false, reason: 'unavailable' | 'changed' | 'refused' | 'lost', error?: SetupError }

const fromBase64Url = (text: string): Uint8Array =>
  Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(text.length / 4) * 4, '=')), c => c.charCodeAt(0))
const toBase64Url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const fromHex = (text: string): Uint8Array => Uint8Array.from(text.match(/../g) ?? [], pair => parseInt(pair, 16))

const joined = (...parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let at = 0
  for (const part of parts) { out.set(part, at); at += part.length }
  return out
}

export interface CompareOptions {
  /** `POST /server/muon/setup/driver/compare`. */
  post: (body: Record<string, unknown>) => Promise<unknown>;
  /** Over Bluetooth: the printer's id and this page's, 64 hex digits each. */
  ends?: { printer: string, page: string };
  /** For tests: this page's number. */
  random?: () => Uint8Array;
}

export async function compareWithPrinter ({ post, ends, random }: CompareOptions): Promise<Compared> {
  // Not `crypto.subtle`: a page the printer serves itself over plain http has none.
  const { sha256 } = await import('@noble/hashes/sha2')
  const label = new TextEncoder().encode(LABEL)
  const failed = (answer: CompareAnswer | null): Compared => {
    const error = answer?.error
    if (!error) return { ok: false, reason: 'lost' }
    return { ok: false, reason: /^compare_(unavailable|not_over_bluetooth)$/.test(error.code) ? 'unavailable' : 'refused', error }
  }

  const first = await post({}) as CompareAnswer | null
  if (!first?.ok || !first.id || !first.pub || !first.commit) return failed(first)
  const own = random?.() ?? crypto.getRandomValues(new Uint8Array(16))
  const second = await post({ id: first.id, number: toBase64Url(own) }) as CompareAnswer | null
  if (!second?.ok || !second.number) return failed(second)

  const pub = fromBase64Url(first.pub)
  const theirs = fromBase64Url(second.number)
  if (toBase64Url(sha256(joined(label, Uint8Array.of(0), pub, theirs))) !== first.commit) return { ok: false, reason: 'changed' }
  const digest = sha256(joined(label, Uint8Array.of(1), pub, theirs, own, ends ? fromHex(ends.printer.toLowerCase() + ends.page.toLowerCase()) : new Uint8Array()))
  // The first 40 bits, five at a time.
  let code = ''
  for (let bit = 0; bit < 40; bit += 5) {
    const at = bit >> 3
    code += ALPHABET[((digest[at] << 8 | digest[at + 1]) >> (11 - (bit & 7))) & 31]
  }
  return { ok: true, code }
}

/** "1D54N5N7" as "1D54 N5N7", as the printer's screen groups it; six characters as "F6Q TDH". */
export function groupedCharacters (code: string): string {
  const plain = code.replace(/\s+/g, '').toUpperCase()
  return plain.length > 4 ? `${plain.slice(0, plain.length / 2)} ${plain.slice(plain.length / 2)}` : plain
}
