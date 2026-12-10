/** The reset ticket from "This wasn't me", kept in page memory only (SPEC 7.12, 7.13). */
interface CancelState {
  ticket: string | null
  maskedEmail: string
  continuePath: string | null
}

let cancelled: CancelState | null = null

export function setCancelTicket (ticket: string | null, maskedEmail: string, continuePath: string | null) {
  cancelled = { ticket, maskedEmail, continuePath }
}

export function takeCancelState (): CancelState | null {
  return cancelled
}

export function clearCancelState () {
  cancelled = null
}

window.addEventListener('pagehide', clearCancelState)
