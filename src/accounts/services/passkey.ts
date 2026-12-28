import { usePasskey } from '@/services/account/webauthn'
import { ApiProblem, apiFetch } from './api'
import type { SignInSession } from './session'

export async function endPasskeySession (session: SignInSession, accountId?: string) {
  try {
    const headers = accountId ? { 'X-Muon-Account': accountId } : undefined
    await apiFetch('/v1/auth/sign-out', { method: 'POST', bearer: session.token, headers })
  } catch (error) {
    if (!(error instanceof ApiProblem && error.status === 401)) throw error
  }
}

export async function signInWithPasskey (signal: AbortSignal): Promise<SignInSession> {
  const { ceremony_id: ceremony, options } = await apiFetch<{
    ceremony_id: string
    options: { publicKey: Record<string, unknown> }
  }>('/v1/auth/passkey/options', {
    method: 'POST',
    signal
  })
  const credential = await usePasskey(options.publicKey, signal)
  return apiFetch('/v1/auth/passkey', {
    method: 'POST',
    body: { ceremony_id: ceremony, credential, device: 'accounts-web', refresh: false },
    signal
  })
}
