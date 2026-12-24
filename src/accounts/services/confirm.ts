import { apiFetch } from './api'

export const ADMIN_HOME = 'https://admin.muon3d.com/'

export interface ConfirmContext {
  client: { id: string, label: string, home_uri: string }
  account: { display_name: string, email: string, initial: string }
  signed_in: { method: string, at: string }
  last_passkey_at: string | null
  passkey_fresh: boolean
  has_passkey: boolean
  staff: boolean
}

export function getConfirmContext (client: string, signal?: AbortSignal): Promise<ConfirmContext> {
  return apiFetch('/v1/auth/confirm-context?' + new URLSearchParams({ client }), { signal })
}

/**
 * Why a staff session ended, as the site says it in `ended=`. It only chooses words: nothing is decided by it.
 * `signed_out` stands for every other end too (a role lost, a passkey removed), so it doesn't say who did it.
 */
export function endedReason (value: unknown): string | null {
  if (value === 'idle') return 'You were away for 15 minutes.'
  if (value === 'limit') return 'A staff session lasts 60 minutes.'
  if (value === 'signed_out') return 'You were signed out.'
  return null
}
