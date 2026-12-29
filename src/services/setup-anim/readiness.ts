import { ACTIONS, missingFor, PRINTER_CHECKS, type PartsAction } from './parts'

export const PRESS_MS = 3000

/** Sleep can pause the steady clock. Clock corrections can move the wall clock backwards. */
export function pressExpired () {
  const wall = Date.now()
  const steady = performance.now()
  return () => Date.now() - wall > PRESS_MS || performance.now() - steady > PRESS_MS
}

interface MachineStatus {
  m1_machine?: {
    activity?: string
    gate?: unknown
    missing?: Record<string, unknown>
    ready?: Record<string, boolean>
  }
  print_stats?: { state?: string }
  idle_timeout?: { state?: string }
  pause_resume?: { is_paused?: boolean }
}

export function atWork (status: unknown, state?: string, ownMove = false): boolean {
  const s = status as MachineStatus | undefined
  const m = s?.m1_machine
  return !!m?.gate || !!s?.pause_resume?.is_paused ||
    ['printing', 'paused', 'preparing', 'waiting', 'stopped', 'offline', 'updating', 'unknown'].includes(m?.activity ?? '') ||
    ['loading', 'printing', 'paused'].includes(state ?? '') ||
    ['printing', 'paused'].includes(s?.print_stats?.state ?? '') ||
    (!ownMove && (state === 'busy' || m?.activity === 'busy' || String(s?.idle_timeout?.state).toLowerCase() === 'printing'))
}

export function paused (status: unknown, state?: string): boolean {
  const s = status as MachineStatus | undefined
  return state === 'paused' || s?.print_stats?.state === 'paused' ||
    s?.pause_resume?.is_paused === true || s?.m1_machine?.activity === 'paused'
}

/** Older software can support one of these lists without supporting the others. */
export function reportedParts (status: unknown, action: PartsAction): string[] {
  const missing = (status as MachineStatus | undefined)?.m1_machine?.missing
  return missing ? ACTIONS[action].filter(key => Object.prototype.hasOwnProperty.call(missing, key)) : []
}

const UNREAD = "Control couldn't check the fitted parts. Try again."

/** An unsupported field is left to Klipper. A lost or malformed report is never an all-clear. */
export function partsRefusal (status: unknown, action: PartsAction, required: readonly string[] = []): string {
  const machine = (status as MachineStatus | undefined)?.m1_machine
  const missing = machine?.missing
  if (missing != null && (typeof missing !== 'object' || Array.isArray(missing))) return UNREAD
  const [step] = missingFor(status, action)
  if (step) return 'Check the ' + step + '.'
  for (const key of ACTIONS[action]) {
    if (!missing || !Object.prototype.hasOwnProperty.call(missing, key)) {
      if (required.includes(key)) return UNREAD
      continue
    }
    const codes = missing[key]
    if (!Array.isArray(codes) || !codes.every(code => typeof code === 'string' && code.length)) return UNREAD
    // ready.print is false for *any* reason, including no filament. Only a
    // fitting step above needs an answer here. All other codes belong to Klipper.
    if (action === 'print') continue
    for (const code of codes) {
      if (Object.prototype.hasOwnProperty.call(PRINTER_CHECKS, code)) return PRINTER_CHECKS[code]
    }
    const ready = machine?.ready?.[key]
    if (ready != null && typeof ready !== 'boolean') return UNREAD
    if (codes.length || ready === false) return 'The printer has not confirmed it is ready to move.'
  }
  return ''
}

export function partsReady (status: unknown, action: PartsAction, required: boolean | readonly string[] = false): boolean {
  return !partsRefusal(status, action, typeof required === 'boolean' ? (required ? ACTIONS[action] : []) : required)
}

/** Only the selected printer has a live setup dialog. Other targets use the fresh read alone. */
export interface StartPage {
  wait?: Promise<boolean>
  required: string[]
  current: () => boolean
}
export const setupPage: { beforeStart?: (queue: boolean) => StartPage | undefined } = {}
