import Vue from 'vue'
import { EventBus } from '@/eventBus'
import { missingFor, type PartsAction } from './parts'

/**
 * An action Control asked for that the printer says needs parts (KAN-6012).
 * The pop-up (SetupPartsDialog) shows while one is waiting here. Once nothing is
 * missing it asks, and only that answer runs `proceed`: fitting a part never
 * moves anything by itself (KAN-13018).
 */
export interface PendingParts {
  action: PartsAction
  proceed: () => void
}

export const partsGate = Vue.observable({ pending: null as PendingParts | null })

/**
 * Whether `action` has to wait for parts. When the printer lists parts the
 * action needs, the pop-up opens, `proceed` is kept for the person to press
 * once the last part is fitted, and true comes back (the caller does nothing now). A printer that
 * doesn't say (no `m1_machine`) never holds an action back.
 */
export function needParts (status: unknown, action: PartsAction, proceed: () => void): boolean {
  if (missingFor(status, action).length === 0) return false
  partsGate.pending = { action, proceed }
  return true
}

export function clearPending (): void {
  partsGate.pending = null
}

export const BUSY_LINE = 'The printer is busy, so this was not started. Try again when it has finished.'

/**
 * Whether a print start must not be sent now (KAN-13018): a part is missing
 * (the pop-up says which), or the printer is busy or already holds a print.
 */
export function holdPrintStart (store: { state: any, getters: any }, start: () => void): boolean {
  const status = store.state.printer?.printer
  if (needParts(status, 'print', start)) return true
  const state = store.getters['printer/getPrinterState'] as string | undefined
  if (status?.m1_machine?.gate || ['printing', 'paused', 'busy'].includes(state ?? '')) {
    EventBus.$emit(BUSY_LINE, { type: 'warning' })
    return true
  }
  return false
}
