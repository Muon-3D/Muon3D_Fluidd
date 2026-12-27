import { usePasskey } from '@/services/account/webauthn'
import { apiFetch } from './api'
import type { SignInSession } from './session'

interface SignInOptions {
  staff?: boolean
  handle?: string
  signal?: AbortSignal
}

/** `staff`: the sign-in is for a staff site, and the request for the passkey says so. */
export async function signInWithPasskey ({ staff = false, handle, signal }: SignInOptions = {}): Promise<SignInSession> {
  const { ceremony_id: ceremony, options } = await apiFetch<{
    ceremony_id: string
    options: { publicKey: Record<string, unknown> }
  }>('/v1/auth/passkey/options', {
    method: 'POST',
    body: staff || handle
      ? {
          ...(staff ? { purpose: 'staff_session' } : {}),
          ...(handle ? { handle } : {})
        }
      : undefined,
    signal
  })
  const allowed = options.publicKey.allowCredentials
  if (handle && (!Array.isArray(allowed) || !allowed.length)) {
    throw new Error('No passkeys were listed for this account.')
  }
  const credential = await usePasskey(options.publicKey, signal)
  return apiFetch('/v1/auth/passkey', {
    method: 'POST',
    body: { ceremony_id: ceremony, credential, device: 'accounts-web', refresh: false },
    signal
  })
}
