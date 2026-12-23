import Vue from 'vue'
import { EventBus } from '@/eventBus'
import { missingFor, type PartsAction } from './parts'
import { BUSY_LINE, printBlock } from './print-block'

/**
 * An action Control asked for that the printer says needs parts (KAN-6012).
 * The pop-up (SetupPartsDialog) shows while one is waiting here. Once nothing is
 * missing it asks, and only that answer runs `proceed`: fitting a part never
 * moves anything by itself (KAN-13018).
 */
export interface PendingParts {
  action: PartsAction
  proceed: () => void
  /** What is asked once the part is fitted, when it isn't Home, Start or Resume. */
  ask?: { line: string, button: string }
}

export const partsGate = Vue.observable({ pending: null as PendingParts | null })

/**
 * Whether `action` has to wait for parts. When the printer lists parts the
 * action needs, the pop-up opens, `proceed` is kept for the person to press
 * once the last part is fitted, and true comes back (the caller does nothing now). A printer that
 * doesn't say (no `m1_machine`) never holds an action back.
 */
export function needParts (status: unknown, action: PartsAction, proceed: () => void, ask?: PendingParts['ask']): boolean {
  if (missingFor(status, action).length === 0) return false
  partsGate.pending = ask ? { action, proceed, ask } : { action, proceed }
  return true
}

export function clearPending (): void {
  partsGate.pending = null
}

export { BUSY_LINE }

/**
 * Whether a print start must not be sent now (KAN-13018): a part is missing
 * (the pop-up says which), or the printer is busy or already holds a print.
 */
export function holdPrintStart (store: { state: any, getters: any }, start: () => void): boolean {
  const status = store.state.printer?.printer
  if (needParts(status, 'print', start)) return true
  const why = printBlock(status, store.getters['printer/getPrinterState'] as string | undefined)
  if (why) EventBus.$emit(why, { type: 'warning' })
  return !!why
}

/** The queue may be set going behind a running print; with the printer idle it starts one, so the same rule holds. */
export function holdQueueStart (store: { state: any, getters: any }, start: () => void): boolean {
  const state = store.getters['printer/getPrinterState'] as string | undefined
  return state !== 'printing' && state !== 'paused' && holdPrintStart(store, start)
}
