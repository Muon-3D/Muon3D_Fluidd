import { usePasskey } from '@/services/account/webauthn'
import { apiFetch } from './api'
import type { SignInSession } from './session'

interface SignInOptions {
  staff?: boolean
  signal?: AbortSignal
}

/** `staff`: the sign-in is for a staff site, and the request for the passkey says so. */
export async function signInWithPasskey ({ staff = false, signal }: SignInOptions = {}): Promise<SignInSession> {
  const { ceremony_id: ceremony, options } = await apiFetch<{
    ceremony_id: string
    options: { publicKey: Record<string, unknown> }
  }>('/v1/auth/passkey/options', {
    method: 'POST',
    body: staff ? { purpose: 'staff_session' } : undefined,
    signal
  })
  const credential = await usePasskey(options.publicKey, signal)
  return apiFetch('/v1/auth/passkey', {
    method: 'POST',
    body: { ceremony_id: ceremony, credential, device: 'accounts-web', refresh: false },
    signal
  })
}
