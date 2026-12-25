/**
 * A printer opened securely (KAN-13413): the person's "Connect anyway" for it is over, wherever it was kept. Under its id, and
 * under each address it is known at: a card whose printer the person had yet to confirm keeps it by the address alone
 * (KAN-13412), and that page would otherwise still open the address without encryption, unasked, for the rest of the hour.
 */
import store from '@/store'
import type { InstanceConfig } from '@/store/config/types'
import { discoveryState, lanAddresses } from './discovery'
import { knownAddresses } from './known-addresses'
import { forgetPlain, forgetPlainOf, hostName, plainKey } from './plain-choice'

export function plainIsOver (id: string | null | undefined): void {
  if (!id) return
  const want = id.toLowerCase()
  const is = (other: unknown) => typeof other === 'string' && other.toLowerCase() === want
  forgetPlain(want)
  forgetPlainOf(want)
  // Each list by itself: one that cannot be read costs the others nothing.
  const lists: Array<() => Array<string | null | undefined>> = [
    () => knownAddresses(want),
    () => (store.state.config.instances as InstanceConfig[]).filter(i => is(i.endpointId) || is(i.stopId)).flatMap(i => [hostName(i.apiUrl), i.mdnsHost]),
    () => discoveryState.cloud.filter(p => is(p.printerId)).flatMap(p => p.localAddrs),
    () => discoveryState.found.filter(l => is(l.endpointId)).flatMap(lanAddresses)
  ]
  for (const hosts of lists) {
    try {
      for (const host of hosts()) if (host) forgetPlain(plainKey(null, host))
    } catch { /* the next list */ }
  }
}
