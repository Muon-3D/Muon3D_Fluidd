import Vue from 'vue'
import { missingFor, type PartsAction } from './parts'
import { reportedParts } from './readiness'
import { interruptMark } from '@/services/print-start/interrupt'

const MAX_WAIT = 10 * 60 * 1000
export const PRESS_KEY = 'parts-press'

export interface PendingParts {
  action: PartsAction
  label: string
  uncertain: boolean
  required: string[]
  current: () => boolean
  proceed: (expired: () => boolean) => void
  cancel?: (reason?: string) => void
}

export const partsGate = Vue.observable({ pending: null as PendingParts | null })
let timer: ReturnType<typeof setTimeout> | undefined

/** A press in another tab retires older questions. No command or printer data is shared. */
export function lastPress () {
  try { return localStorage.getItem(PRESS_KEY) } catch { return null }
}

export function needParts (status: unknown, action: PartsAction, proceed: PendingParts['proceed'], label = '', cancel?: PendingParts['cancel'], uncertain = false): boolean {
  if (!missingFor(status, action).length) return false
  clearPending()
  const mark = interruptMark()
  const other = lastPress()
  const wall = Date.now()
  const steady = performance.now()
  const current = () => mark === interruptMark() && other === lastPress() &&
    Date.now() - wall < MAX_WAIT && performance.now() - steady < MAX_WAIT
  partsGate.pending = { action, label, uncertain, required: reportedParts(status, action), current, proceed, cancel }
  timer = setTimeout(clearPending, MAX_WAIT)
  return true
}

export function clearPending (reason?: string): void {
  const pending = partsGate.pending
  clearTimeout(timer)
  partsGate.pending = null
  pending?.cancel?.(reason)
}

/** Consume the exact question before calling back, even if another click is already queued. */
export function answerParts (pending: PendingParts, expired: () => boolean): void {
  if (partsGate.pending !== pending) return
  if (!pending.current()) return clearPending()
  clearTimeout(timer)
  partsGate.pending = null
  try { localStorage.setItem(PRESS_KEY, String(Math.random())) } catch { /* storage unavailable */ }
  pending.proceed(expired)
}
