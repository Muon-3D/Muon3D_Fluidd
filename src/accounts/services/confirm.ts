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
