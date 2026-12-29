import type { PartsAction } from './parts'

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

export function atWork (status: unknown, state?: string): boolean {
  const s = status as MachineStatus | undefined
  const m = s?.m1_machine
  return !!m?.gate || !!s?.pause_resume?.is_paused ||
    ['busy', 'printing', 'paused', 'preparing', 'waiting', 'stopped', 'offline', 'updating', 'unknown'].includes(m?.activity ?? '') ||
    ['loading', 'printing', 'paused', 'busy'].includes(state ?? '') ||
    ['printing', 'paused'].includes(s?.print_stats?.state ?? '') ||
    s?.idle_timeout?.state?.toLowerCase() === 'printing'
}

/** Once the printer has reported parts, silence is not an all-clear. */
export function partsReady (status: unknown, action: PartsAction, required = false): boolean {
  const machine = (status as MachineStatus | undefined)?.m1_machine
  // Some printers return null for each requested field of an unsupported object.
  // Never accept that answer once this printer has advertised parts.
  if (!machine || (machine.missing === null && machine.ready === null && machine.activity === null && machine.gate === null)) return !required
  const keys = action === 'home' ? ['home_xy', 'home_z'] : [action]
  return keys.every(key => {
    const codes = machine.missing?.[key]
    return Array.isArray(codes) && codes.length === 0 && machine.ready?.[key] !== false
  })
}

/** Only the selected printer has a live setup dialog. Other targets use the fresh read alone. */
export interface StartPage {
  wait?: Promise<boolean>
  current: () => boolean
}
export const setupPage: { beforeStart?: (queue: boolean) => StartPage | undefined } = {}
