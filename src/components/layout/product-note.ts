import { networkState } from '@/services/connection/network'
import { cloudUnreachable } from '@/services/muon-cloud/outage'

export function productNote (printerServed: boolean) {
  return printerServed && (!networkState.online || cloudUnreachable()) ? 'These need the internet.' : undefined
}
