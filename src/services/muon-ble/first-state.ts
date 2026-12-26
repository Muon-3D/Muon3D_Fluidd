/**
 * What a person needs first of a printer opened over Bluetooth: what it is doing, how hot it is and how far a print is
 * (KAN-13765).
 *
 * Bluetooth carries about 14 kB a second. The page's own first answer, with every object it follows, is about 30 kB, and it
 * came after a dozen others: the state stood on the page 8.6 s after the printer was chosen (measured on Wellie, 24 Dec
 * 2026). So this one small question goes out as soon as the printer has let the page in, and its answer is shown until
 * the full one, with the live updates, is there.
 *
 * Only to be seen: the head's position is not among it, and it never counts as this connection's own report of it
 * (control/safe-move.ts).
 */
export const FIRST_STATE_QUERY = '/printer/objects/query?' + [
  'webhooks=state,state_message',
  'print_stats=state,filename,message,print_duration,total_duration,info',
  'idle_timeout=state',
  'virtual_sdcard=progress,file_position,is_active',
  'display_status=progress,message',
  'pause_resume=is_paused',
  'heaters=available_heaters,available_sensors',
  'heater_bed=temperature,target',
  'extruder=temperature,target'
].join('&')

export type FirstState = Record<string, Record<string, unknown>>

/** An answer older than this says nothing of the printer now. */
const FRESH_MS = 15_000

let asked: { printerId: string, at: number, answer: Promise<FirstState | null> } | null = null

/** Asks for it. Never in the way of the open: no answer is no first state. */
export function askFirstState (printerId: string, fetchPath: (path: string) => Promise<Response>): void {
  const read = async (): Promise<FirstState | null> => {
    const response = await fetchPath(FIRST_STATE_QUERY)
    if (!response.ok) return null
    return ((await response.json()) as { result?: { status?: FirstState } }).result?.status ?? null
  }
  const answer = read().catch((): null => null)
  asked = { printerId, at: Date.now(), answer }
}

/** The answer, once: for this printer and this open only. */
export async function takeFirstState (printerId: string): Promise<FirstState | null> {
  const mine = asked
  if (mine?.printerId !== printerId) return null
  asked = null
  const state = await mine.answer
  return Date.now() - mine.at < FRESH_MS ? state : null
}
