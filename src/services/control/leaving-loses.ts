/**
 * What leaving this page would lose, as the product menu says it; '' for nothing (KAN-13411). Ask at the moment of
 * leaving: a running stop, a send and a start are plain counts that no render follows.
 */
import { stopMarks, stopState } from './emergency-stop'
import { stopOrItsAnswer } from './leave-page'
import { stopRunning } from './stop-running'
import { anyBluetoothLink } from '@/services/muon-ble/link'
import { setupBluetooth } from '@/services/muon-ble/setup-running'
import { commandsInFlight } from '@/services/muon-cloud/commands-in-flight'
import { printSendsRunning } from '@/services/print-many/sends-running'
import type { FilesUpload } from '@/store/files/types'

type Store = Parameters<typeof commandsInFlight>[0] & { state: { files?: { uploads?: unknown[] } } }

export function leavingLoses (store: Store | undefined): string {
  // Every press still running and every "NOT stopped" on the page, not only the last press the notice is about.
  if (stopOrItsAnswer()) {
    const confirmed = !stopRunning() && stopState.phase === 'stopped' && !Object.keys(stopMarks.failed).length
    return confirmed
      ? 'Opens in a new tab, so the stop\'s answer stays on this page.'
      : 'Opens in a new tab: the emergency stop is not confirmed yet.'
  }
  if (anyBluetoothLink() || setupBluetooth()) return 'Opens in a new tab, so the printer stays connected over Bluetooth.'
  const uploads = (store?.state.files?.uploads ?? []) as FilesUpload[]
  if (uploads.some(file => !file.cancelled && !file.complete)) return 'Opens in a new tab, so the upload carries on.'
  return printSendsRunning() || commandsInFlight(store) ? 'Opens in a new tab, so what is being sent to a printer carries on.' : ''
}
