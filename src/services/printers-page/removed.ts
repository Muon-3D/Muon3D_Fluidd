import Vue from 'vue'
import type { InstanceConfig } from '@/store/config/types'

/** A printer Remove just took away, kept in memory for Undo: nothing about it is stored. */
export interface RemovedPrinter {
  name: string;
  entries: Array<{ instance: InstanceConfig, index: number }>;
}

/** Shared by the Printers page and the header switcher; the toast that offers Undo lives in the app shell. */
export const removedState = Vue.observable<{ removed: RemovedPrinter | null, open: boolean }>({ removed: null, open: false })

export function rememberRemoved (removed: RemovedPrinter): void {
  removedState.removed = removed
  removedState.open = true
}

/** The entries to put back, lowest position first so each lands where it was; clears the toast. */
export function takeRemoved (): RemovedPrinter['entries'] {
  const removed = removedState.removed
  removedState.open = false
  removedState.removed = null
  return removed ? [...removed.entries].sort((a, b) => a.index - b.index) : []
}

/** The toast closed by itself (its time ran out) or was dismissed: the printer stays removed. */
export function forgetRemoved (): void {
  removedState.open = false
  removedState.removed = null
}
