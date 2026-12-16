import { apiFetch } from './api'
import type { SignInSession } from './session'

// KAN-7824 capability on an MFA challenge. Never start a push from the browser.
export interface AppApproval {
  number: string
  expiresAt: number
}

export function readApproval (value: unknown): AppApproval | undefined {
  if (!value || typeof value !== 'object') return
  const { number, expires_at: expires } = value as Record<string, unknown>
  if (typeof number !== 'string' || !/^\d{2,3}$/.test(number)) return
  if (typeof expires !== 'number' || !Number.isSafeInteger(expires) || expires * 1000 <= Date.now()) return
  return { number, expiresAt: Math.min(expires * 1000, Date.now() + 120000) }
}

export async function checkApproval (token: string, signal: AbortSignal) {
  const result = await apiFetch<{ state: string, session?: SignInSession }>('/v1/auth/mfa/approval', {
    method: 'POST', body: { mfa_token: token }, signal
  })
  if (result.state === 'pending' || result.state === 'denied' || result.state === 'expired') return result.state
  const session = result.session
  if (result.state !== 'approved' || typeof session?.token !== 'string' || !session.token ||
    typeof session.account?.email !== 'string' || typeof session.account.name !== 'string') throw new Error('Invalid approval response')
  return session
}
