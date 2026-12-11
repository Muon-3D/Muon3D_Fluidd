import { apiFetch } from './api'
import { clearTokensNow } from './oauth-trip'

export const providerNames = {
  google: 'Google',
  github: 'GitHub',
  microsoft: 'Microsoft',
  apple: 'Apple'
} as const

export type ProviderId = keyof typeof providerNames
export type ProviderIntent = 'signin' | 'signup' | 'link'

export interface Provider {
  id: string
  enabled: boolean
  last_used?: boolean
  state?: 'coming_soon'
  flow?: 'redirect'
}

export type BrandProvider = Provider & { id: ProviderId }

export const providerIds: readonly ProviderId[] = ['google', 'github', 'microsoft', 'apple']

export async function getProviders (): Promise<Provider[]> {
  const response = await apiFetch<{ providers: Provider[] }>('/v1/auth/providers')
  return response.providers
}

export function orderProviders (list: readonly Provider[]): BrandProvider[] {
  const ordered: BrandProvider[] = []
  for (const id of providerIds) {
    const provider = list.find(provider => provider.id === id)
    if (provider) ordered.push({ ...provider, id })
  }

  const lastUsed = ordered.findIndex(provider => provider.enabled && provider.last_used)
  if (lastUsed > 0) ordered.unshift(...ordered.splice(lastUsed, 1))
  return ordered
}

interface StartOptions {
  returnTo?: string
  loginHint?: string
}

export function startProvider (id: ProviderId, intent: ProviderIntent, { returnTo, loginHint }: StartOptions = {}): void {
  // A provider sign-in is a new sign-in: the last person's account tokens go first, with no dependence on the lazy OAuth chunk (KAN-9877).
  clearTokensNow()
  const query = new URLSearchParams({ intent })
  // The console also validates the client against its registered clients.
  if (returnTo?.startsWith('/authorize?') && new URLSearchParams(returnTo.slice(11)).get('client_id')) {
    query.set('return', returnTo)
  }
  if (loginHint && loginHint.length <= 254) query.set('login_hint', loginHint)
  if (providerIds.includes(id)) location.assign(`/oauth/${id}/start?${query}`)
}
