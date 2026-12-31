import Vue from 'vue'
import { MAX_ATTEMPTS, type RecoveryBannerModel } from './model'
import { ACTIVE_PHASES } from '@/services/updates/model'
import { updateWatch } from '@/services/updates/watch'

/** What the recovery is doing now. Its own module, so a mixin the controller imports can read it (KAN-15025). */
export interface RecoveryState extends RecoveryBannerModel {
  delegatedToPeer: boolean;
  incidentCount: number;
  printerKey: string;
}

export const recoveryState = Vue.observable<RecoveryState>({
  phase: 'idle',
  incident: null,
  attempt: 0,
  maxAttempts: MAX_ATTEMPTS,
  manual: false,
  canControl: false,
  autoRestartEnabled: true,
  delegatedToPeer: false,
  incidentCount: 0,
  printerKey: ''
})

/** A software update is under way: its services restart as part of it, so nobody is sent to restart one by hand. */
export function updateUnderWay (store?: { state?: { version?: { busy?: boolean } } } | null): boolean {
  const watching = !!updateWatch.remembered && ACTIVE_PHASES.includes(updateWatch.remembered.phase)
  return watching || !!store?.state?.version?.busy
}
