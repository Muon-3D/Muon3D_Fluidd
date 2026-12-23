/**
 * Whose a waiting account request is (`account_check`): the first 16 hex digits of SHA-256 of the account's address,
 * trimmed and in small letters. A pure-JS hash, because the printer's own page is plain http, with no WebCrypto.
 */
import { sha256 } from '@noble/hashes/sha256'

export const accountCheck = (email: string): string =>
  Array.from(sha256(new TextEncoder().encode(email.trim().toLowerCase())).slice(0, 8), b => b.toString(16).padStart(2, '0')).join('')
