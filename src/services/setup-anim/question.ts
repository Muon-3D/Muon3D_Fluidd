import { httpClientActions } from '@/api/httpClientActions'

/** The printer's question after a wait (KAN-13018): the print goes on only after a yes that names this question. */
export interface PrinterQuestion {
  id: string
  /** The file that would start, without its folder. */
  file: string
}

interface Gate {
  action?: string
  state?: string
  missing?: unknown
  since?: unknown
  file?: string | null
  confirm_id?: string | null
}

const gateOf = (status: unknown): Gate | null =>
  (status as { m1_machine?: { gate?: Gate | null } | null } | null | undefined)?.m1_machine?.gate ?? null

/** Whether the printer itself is holding a print: for something missing, or for an answer. */
export function holdsPrint (status: unknown): boolean {
  const gate = gateOf(status)
  return !!gate && gate.action !== 'resume'
}

export function questionOf (status: unknown): PrinterQuestion | null {
  const gate = gateOf(status)
  if (!holdsPrint(status) || gate?.state !== 'confirm' || !gate.confirm_id) return null
  return { id: gate.confirm_id, file: (gate.file ?? '').split('/').pop() ?? '' }
}

/** Which wait this is: a pop-up that was closed stays closed until something else is missing or another question is asked. */
export function holdKey (status: unknown): string {
  const gate = gateOf(status)
  return gate ? JSON.stringify([gate.since ?? null, gate.missing ?? null, gate.confirm_id ?? null]) : ''
}

/** Says yes to the question with this id. '' when the printer took it, else what to tell the person. */
export async function sayYes (id: string): Promise<string> {
  try {
    await httpClientActions.post('/printer/print/confirm', { id })
    return ''
  } catch (error) {
    const response = (error as { response?: { data?: { error?: string | { message?: string } } } }).response
    if (!response) return "The printer didn't answer. Check the printer, then try again."
    // The printer's own sentence as it is ("That question is no longer open…"); a bare code is nothing to read.
    const answer = response.data?.error
    const text = (typeof answer === 'string' ? answer : answer?.message) ?? ''
    return /\s/.test(text) ? text : "The printer didn't take the answer. Try again, or cancel the print."
  }
}

/** What to say when a wait ran out, from the printer's own message; null when the print ended for another reason. */
export function waitRanOut (stats: { state?: string, message?: string } | null | undefined): string | null {
  if (stats?.state !== 'error') return null
  const why = /^Not ready to print after [^:]*:?\s*([\s\S]*)$/.exec(stats.message ?? '')
  if (!why) return null
  if (/nobody confirmed/i.test(why[1])) return "The print didn't start: nobody confirmed that the plate is empty."
  const missing = why[1].trim().replace(/\.$/, '')
  return missing ? `The print didn't start: something was still missing. ${missing}.` : "The print didn't start: it waited too long."
}
