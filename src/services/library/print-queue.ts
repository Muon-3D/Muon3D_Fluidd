import Vue from 'vue'
import { onAccountCleared } from '@/services/muon-cloud/account-events'

export interface QueuedLibraryPrint {
  key: string;
  title: string;
  printer: string;
  route: string;
}

/** Jobs waiting for a person to review and start them in Control. */
export const libraryPrintQueue = Vue.observable({ rows: [] as QueuedLibraryPrint[] })

export function queueLibraryPrint (entry: QueuedLibraryPrint) {
  libraryPrintQueue.rows = [...libraryPrintQueue.rows.filter(row => row.key !== entry.key), entry]
}

export function removeLibraryPrint (key: string) {
  libraryPrintQueue.rows = libraryPrintQueue.rows.filter(row => row.key !== key)
}

onAccountCleared(() => { libraryPrintQueue.rows = [] })
