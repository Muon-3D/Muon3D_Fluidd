/**
 * Confirming an address from the mailed link on the accounts site (KAN-9663). Same console endpoint Control's
 * /account/verify-email uses. The token is read once, taken out of the address bar, and never stored.
 */
import { apiFetch } from './api'

/** The token in a mail link: the URL fragment only (`#token=�`). A query string is never read, since it reaches servers and logs. */
export function emailTokenFromLocation (hash: string): string {
  const match = /(?:^|&)token=([0-9a-zA-Z_-]{16,256})(?:&|$)/.exec(hash.replace(/^#/, ''))
  return match ? match[1] : ''
}

/**
 * Confirming an address from the mailed link on the accounts site (KAN-9663). Same console endpoint Control's
 * /account/verify-email uses. The token is read once, taken out of the address bar, and never stored.
 */
import { apiFetch } from './api'

/** The token in a mail link: `#token=…` (preferred) or Control's older `?token=…`. */
export function emailTokenFromLocation (hash: string, search: string): string {
  for (const part of [hash.replace(/^#/, ''), search.replace(/^\?/, '')]) {
    const match = /(?:^|&)token=([0-9a-zA-Z_-]{16,256})(?:&|$)/.exec(part)
    if (match) return match[1]
  }
  return ''
}

/**
 * Confirm the address, or finish changing it. `signedOut` is true when the console ended every session of the
 * account (a completed address change does), so the page says "sign in again" instead of claiming a live session.
 */
export async function verifyEmailToken (token: string): Promise<{ email: string, signedOut: boolean }> {
  const answer = await apiFetch<{ ok: boolean, email?: string, signed_out?: boolean }>('/v1/auth/email/verify', {
    method: 'POST',
    body: { token }
  })
  return { email: answer.email ?? '', signedOut: answer.signed_out === true }
}
