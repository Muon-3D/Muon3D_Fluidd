import { networkState } from '@/services/connection/network'
import { recentCloudMiss } from '@/services/muon-cloud/outage'

export function productNote (printerServed: boolean) {
  return printerServed && (!networkState.online || recentCloudMiss()) ? 'These need the internet.' : undefined
}
