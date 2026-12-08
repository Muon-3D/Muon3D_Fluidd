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

/** The human part of a signature, `<Area>: <this> @ <file>`: what the checklist shows as "Error details". */
export function humanPart (signature: string): string {
  return signature.replace(/^[^:]*:\s*/, '').replace(/\s@\s[^@]*$/, '')
}
