import { ApiProblem, apiFetch } from './api'

interface Client {
  id: string
  name: string
  first_party: boolean
}

export async function getClient (id: string, signal?: AbortSignal): Promise<Client | null> {
  // Dot segments are normalized by browsers, even when percent-encoded.
  if (!id || id === '.' || id === '..') return null
  try {
    return await apiFetch<Client>('/v1/auth/clients/' + encodeURIComponent(id), { signal })
  } catch (error) {
    if (error instanceof ApiProblem && error.status === 404) return null
    throw error
  }
}
