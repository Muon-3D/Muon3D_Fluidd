import { ApiProblem, apiFetch } from './api'
import type { SignInSession } from './session'

export const LINK_RESEND_WAIT_S = 60
export const LINK_POLL_MS = 3000
export const LINK_POLL_MAX_MS = 15 * 60 * 1000

export interface LinkRequest {
  requestId: string
  /** Page memory only: never a cookie, storage or URL (SPEC 7.9). */
  pollProof: string
}

export type LinkState = 'pending' | 'used' | 'cancelled' | 'expired'

export async function requestLink (email: string, clientId: string | null, continuePath: string | undefined): Promise<LinkRequest> {
  const body: Record<string, string> = { email }
  if (clientId) body.client_id = clientId
  if (continuePath) body.continue = continuePath
  const answer = await apiFetch<{ request_id: string, poll_proof?: string }>('/v1/auth/magic-link', { method: 'POST', body })
  return { requestId: answer.request_id, pollProof: answer.poll_proof ?? '' }
}

export type CodeAnswer =
  | { kind: 'session', session: SignInSession }
  | { kind: 'mfa', token: string }

/** A 403 carrying an mfa_token is a normal answer here; every other failure is thrown. */
/**
 * The code from the mail, with the handle. The poll proof goes with it: only the browser that asked is told why a code
 * failed (`code_invalid`, `magic_code_burned`); without it the console gives the one plain refusal (KAN-9554).
 */
export async function redeemCode (requestId: string, code: string, pollProof = ''): Promise<CodeAnswer> {
  try {
    const session = await apiFetch<SignInSession>('/v1/auth/magic-link/code', {
      method: 'POST',
      body: { request_id: requestId, code, device: 'accounts-web' },
      headers: pollProof ? { 'Muon-Poll-Proof': pollProof } : undefined
    })
    return { kind: 'session', session }
  } catch (error) {
    if (error instanceof ApiProblem && error.status === 403 && typeof error.ext.mfa_token === 'string' && error.ext.mfa_token) {
      return { kind: 'mfa', token: error.ext.mfa_token }
    }
    throw error
  }
}

export async function linkStatus (request: LinkRequest, signal?: AbortSignal): Promise<LinkState> {
  const answer = await apiFetch<{ state: LinkState }>(
    '/v1/auth/magic-link/status?request=' + encodeURIComponent(request.requestId),
    { headers: { 'Muon-Poll-Proof': request.pollProof }, signal }
  )
  return answer.state
}
