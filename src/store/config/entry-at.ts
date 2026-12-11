/**
 * The saved entry for the printer Fluidd is on at `apiUrl` (KAN-9809). Two printers can be saved at one address (two
 * laptop hotspots hand out the same 192.168.137.x), so the first entry at an address is not necessarily the open
 * one: the active entry is, and only without one does the first at the address do.
 */
export function entryAt<T extends { apiUrl?: string, active?: boolean }> (instances: readonly T[] | null | undefined, apiUrl: string): T | undefined {
  const here = (instances ?? []).filter(i => i.apiUrl === apiUrl)
  return here.find(i => i.active) ?? here[0]
}
