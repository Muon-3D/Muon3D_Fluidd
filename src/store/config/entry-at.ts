import { isWebTransportApiUrl } from '@/services/muon-cloud/origin'
import { localSession } from '@/services/muon-cloud/local-session'

/**
 * The saved entry for the printer Fluidd is on at `apiUrl` (KAN-9809). Two printers can be saved at one address (two
 * laptop hotspots hand out the same 192.168.137.x), so the first entry at an address is not necessarily the open
 * one: the active entry is, and only without one does the first at the address do.
 *
 * A printer open over WebTransport (KAN-9628) has no saved entry at its placeholder address: it is the live session.
 */
export function entryAt<T extends { apiUrl?: string, active?: boolean }> (instances: readonly T[] | null | undefined, apiUrl: string): T | undefined {
  if (isWebTransportApiUrl(apiUrl) && localSession.instance?.apiUrl === apiUrl) return localSession.instance as unknown as T
  const here = (instances ?? []).filter(i => i.apiUrl === apiUrl)
  return here.find(i => i.active) ?? here[0]
}
