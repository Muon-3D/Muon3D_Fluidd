import Vue from 'vue'
import { networkState } from '@/services/connection/network'
import { cloudMissState } from '@/services/muon-cloud/outage'

export function productNote (printerServed: boolean) {
  if (!printerServed) return
  // The first session request can finish before Vue loads. Observe its result here.
  const cloud = Vue.observable(cloudMissState())
  return !networkState.online || cloud.recent ? 'These need the internet.' : undefined
}
