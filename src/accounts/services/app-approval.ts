import { apiFetch } from './api'
import type { SignInSession } from './session'

export interface AppApproval {
  number: string
  expiresAt: number
  sentAt?: number
  device: string
  browser?: string
  passkey: boolean
}

function timestamp (value: unknown) {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value < 8640000000000) return value * 1000
}

export function timeOfDay (time: number) {
  return new Date(time).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
}

export function readApproval (value: unknown): AppApproval | undefined {
  if (!value || typeof value !== 'object') return
  const data = value as Record<string, unknown>
  if (typeof data.number !== 'string' || !/^\d{2}$/.test(data.number)) return
  const expiresAt = timestamp(data.expires_at)
  if (!expiresAt || expiresAt <= Date.now()) return
  return {
    number: data.number,
    expiresAt: Math.min(expiresAt, Date.now() + 120000),
    sentAt: timestamp(data.sent_at),
    device: typeof data.device === 'string' && data.device ? data.device : 'phone',
    browser: typeof data.browser === 'string' ? data.browser : undefined,
    passkey: data.passkey === true
  }
}

function request<T> (path: string, token: string, signal: AbortSignal) {
  return apiFetch<T>('/v1/auth/mfa/approval' + path, { method: 'POST', body: { mfa_token: token }, signal })
}

export async function resendApproval (token: string, signal: AbortSignal) {
  const response = await request<{ app_approval: unknown }>('/resend', token, signal)
  const offer = readApproval(response.app_approval)
  if (!offer) throw new Error('Expected a new request')
  return offer
}

export async function checkApproval (token: string, signal: AbortSignal) {
  const result = await request<{ state: string, session?: SignInSession, approved_at?: number }>('', token, signal)
  if (result.state === 'pending' || result.state === 'denied' || result.state === 'expired') return result.state
  const session = result.session
  if (result.state !== 'approved' || typeof session?.token !== 'string' || !session.token ||
    typeof session.account?.email !== 'string' || !session.account.email ||
    typeof session.account.name !== 'string') throw new Error('Expected a sign-in session')
  return { session, approvedAt: timestamp(result.approved_at) }
}
