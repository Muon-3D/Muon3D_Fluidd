/**
 * Password reset on the accounts site (KAN-9601, E02 7.2). The mail carries a link and a six-digit code; the code
 * works on another device with the address it went to. The address is page memory only (never storage or the URL),
 * and the token only ever lives in a component variable.
 */
import { MIN_PASSWORD } from './signup'
import { apiFetch } from './api'

let address = ''

export function setResetAddress (email: string): void {
  address = email.trim()
}

export function getResetAddress (): string {
  return address
}

export function clearResetAddress (): void {
  address = ''
}

/** Trade the mailed six digits and the address for a short-lived reset ticket. A refusal is always the same 401. */
export async function verifyResetCode (email: string, code: string): Promise<string> {
  const res = await apiFetch<{ reset_token: string }>('/v1/auth/password/reset/verify', {
    method: 'POST',
    body: { email: email.trim(), code }
  })
  return res.reset_token
}

/** Set the new password with the link's token or the ticket. The console signs every device out. */
export async function resetPassword (token: string, password: string): Promise<void> {
  await apiFetch('/v1/auth/password/reset', { method: 'POST', body: { token, password } })
}

/** The token in a mail link: `/reset-password#token=…`. Only the fragment, so it is never sent anywhere. */
export function tokenFromHash (hash: string): string {
  const match = /(?:^#|&)token=([0-9a-f]{16,128})(?:&|$)/i.exec(hash)
  return match ? match[1] : ''
}

export function passwordError (password: string, again: string): string {
  if (password.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters.`
  if (password !== again) return "The two passwords don't match."
  return ''
}
