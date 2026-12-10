/** What the `send-report` event carries (E07 SPEC 5.1.8) and the words the sheet says for it (5.3.1, 5.3.3). */
import type { PrinterRef } from './logs'

export interface SendReportPayload {
  source: 'menu' | 'error-card' | 'rating' | 'help';
  area?: string;
  err?: unknown;
  /** A signature and error the caller already made (a recovery incident names its own). */
  signature?: string;
  error?: string;
  /** The printer in context. Absent: the one Control is connected to; null: none. */
  printer?: PrinterRef | null;
}

const PHRASE: Record<string, string> = {
  PrintPreview: 'the 3D preview',
  Camera: 'the camera view',
  Upload: 'uploads'
}

/** The lead line under "Send a report". */
export function leadText (payload: Pick<SendReportPayload, 'source' | 'area'>): string {
  if (payload.source === 'rating') {
    return 'It goes to Muon support with the printer log, so we can see why the print failed. You’ll get a report number.'
  }
  const what = payload.source === 'menu' || !payload.area ? undefined : PHRASE[payload.area]
  return `It goes to Muon support and helps us fix ${what ?? 'the problem'}. You’ll get a report number.`
}

/** A Klipper recovery incident: its error text is Klipper's own message, not a stack trace. */
export function isRecovery (payload: Pick<SendReportPayload, 'area'>): boolean {
  return payload.area === 'Recovery'
}

/** The checklist label of the error row. */
export function errorRowLabel (payload: Pick<SendReportPayload, 'area'>): string {
  return isRecovery(payload) ? 'Error message' : 'Error details'
}

/** "Sending as ...": the account's name, or "your account" when it is signed in without a name or email. Null when signed out. */
export function accountLine (signed: boolean, name: string | null | undefined): string | null {
  if (!signed) return null
  return `Sending as ${name?.trim() || 'your account'}, so support can reply.`
}

/** The human part of a signature, `<Area>: <this> @ <file>`: what the checklist shows as "Error details". */
export function humanPart (signature: string): string {
  return signature.replace(/^[^:]*:\s*/, '').replace(/\s@\s[^@]*$/, '')
}
