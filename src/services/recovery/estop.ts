/**
 * Tracks when this browser tab sent an emergency stop (M112 / E-STOP), so auto-recovery
 * never restarts automatically after an intentional stop in this tab (KAN-9069).
 *
 * Zero imports so `socketActions.ts` and `recovery/controller.ts` can share it without cycles.
 */
export const ESTOP_HOLD_WINDOW_MS = 60_000

let lastEstopAt: number | null = null

export function noteEmergencyStop (now: number = Date.now()): void {
  lastEstopAt = now
}

export function wasEmergencyStopRecent (now: number = Date.now()): boolean {
  return lastEstopAt !== null && now - lastEstopAt <= ESTOP_HOLD_WINDOW_MS
}

export function resetEmergencyStop (): void {
  lastEstopAt = null
}
