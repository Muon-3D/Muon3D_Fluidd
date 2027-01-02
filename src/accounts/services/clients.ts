import { ApiProblem, apiFetch } from './api'
import { staffSite } from './return'
import { PRODUCT_FULL } from '@/services/suite/product-name'

interface Client {
  id: string
  name: string
  first_party: boolean
}

/** This product's client: its name is written here, whatever the console's client list calls it (KAN-14819). */
export const clientName = <T extends string | null>(id: string | null, name: T): T | string => id === 'fluidd' ? PRODUCT_FULL : name

export async function getClient (id: string, signal?: AbortSignal): Promise<Client | null> {
  // Dot segments are normalized by browsers, even when percent-encoded.
  if (!id || id === '.' || id === '..') return null
  try {
    const client = await apiFetch<Client>('/v1/auth/clients/' + encodeURIComponent(id), { signal })
    return client && { ...client, name: clientName(id, client.name) }
  } catch (error) {
    if (error instanceof ApiProblem && error.status === 404) {
      // The public lookup may omit the staff sites. /authorize enforces staff access.
      const name = staffSite(id)
      return name ? { id, name, first_party: true } : null
    }
    throw error
  }
}
