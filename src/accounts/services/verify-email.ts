/**
 * Confirming an address from the mailed link on the accounts site (KAN-9663). Same console endpoint Control's
 * /account/verify-email uses. The token is taken out of the address bar at once. VerifyEmail keeps it in this tab's
 * sessionStorage so a reload works, and removes it once it is used or refused, or the page is left.
 */
import { ApiProblem, apiFetch } from './api'

/** The token in a mail link: the URL fragment only (`#token=...`). A query string is never read, since it reaches servers and logs. */
export function emailTokenFromLocation (hash: string): string {
  const match = /(?:^|&)token=([0-9a-zA-Z_-]{16,256})(?:&|$)/.exec(hash.replace(/^#/, ''))
  return match ? match[1] : ''
}

/**
 * Confirm the address, or finish changing it. `signedOut` is true when the console ended every session of the
 * account (a completed address change does), so the page says "sign in again" instead of claiming a live session.
 * `already` is true when the link was used before and the address is verified (KAN-12420). It grants nothing.
 */
export async function verifyEmailToken (token: string): Promise<{ email: string, signedOut: boolean, already: boolean }> {
  const answer = await apiFetch<{ ok: boolean, email?: string, signed_out?: boolean, already?: boolean }>('/v1/auth/email/verify', {
    method: 'POST',
    body: { token }
  })
  return { email: answer.email ?? '', signedOut: answer.signed_out === true, already: answer.already === true }
}

/**
 * Today's console answers the sign-up code routes for a verified address with 409 `bad_request` (muon-console
 * `Problem::conflict`), and sends no field saying so. No other status or code means that.
 */
export function isAlreadyVerified (error: unknown): boolean {
  return error instanceof ApiProblem && error.status === 409 && error.code === 'bad_request'
}
