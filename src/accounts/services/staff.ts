import type { Route } from 'vue-router'
import { clientIdOf, parseReturn } from './return'

/** The staff sites that sign in here, by client id. The staff page names them before anybody is signed in. */
const sites = new Map([
  ['admin', 'Admin'],
  ['fleet', 'Fleet'],
  ['observe', 'Observability']
])

export function staffSite (client: string | null): string | null {
  return client ? sites.get(client) ?? null : null
}

/**
 * KAN-13151: a sign-in for a staff site belongs on the staff page, whichever address it came to. Returns that page's
 * query, or null for everybody else. `other=1` ("Other ways to sign in") and any other parameter (an error of a
 * provider, a reset, a check of the email address) belong to the ordinary page.
 */
export function staffSignIn (query: Route['query']): Record<string, string> | null {
  if (Object.keys(query).some(key => key !== 'client' && key !== 'return')) return null
  const client = clientIdOf(query)
  if (!client || !staffSite(client)) return null
  const target = parseReturn(query)
  return { client, ...(target ? { return: target } : {}) }
}

/** Why a staff session ended, as the site says it in `ended=`. It only chooses words: nothing is decided by it. */
export function endedReason (value: unknown): string | null {
  if (value === 'idle') return 'You were away for 15 minutes.'
  if (value === 'limit') return 'A staff session lasts 60 minutes.'
  if (value === 'signed_out') return 'You signed out.'
  return null
}
