/**
 * The link code as the printer's screen shows it (I-882, KAN-9190).
 *
 * The panel (MuonUI `accountLink/format.ts`, `screens/access.ts`) shows six digits in two groups of three
 * ("482 291"), digits only. People type it with or without the space, or paste it with dashes. The expiry is
 * `expires_at` in Unix seconds from the printer's `GET /server/muon/link` while it is in the `code` phase.
 */

export const LINK_CODE_LENGTH = 6

/** "482 291", "482-291", " 482291 " all give "482291". Anything that is not a digit is dropped. */
export function normalizeLinkCode (raw: string): string {
  return (raw || '').replace(/\D/g, '').slice(0, LINK_CODE_LENGTH)
}

/** "482291" -> "482 291", as the panel groups it. */
export function groupLinkCode (code: string): string {
  return normalizeLinkCode(code).replace(/^(\d{3})(\d+)$/, '$1 $2')
}

/** How long a link code lives on the printer, in seconds. */
export const LINK_CODE_LIFETIME_S = 600

/**
 * Where this browser's clock says the code runs out (Unix milliseconds), or null when no countdown should be shown.
 *
 * The printer's clock is not this browser's: a CM4 has no RTC, so before time sync its `expires_at` can be years
 * behind (or ahead). Only the time left, `expires_at` minus the printer's own "now" as this browser sees it, is
 * trusted, and only when it is a possible lifetime of a code. Otherwise nothing is shown.
 */
export function codeDeadlineMs (expiresAt: unknown, nowMs: number): number | null {
  if (typeof expiresAt !== 'number' || !Number.isFinite(expiresAt)) return null
  const left = expiresAt - nowMs / 1000
  if (left < 0 || left > LINK_CODE_LIFETIME_S) return null
  return nowMs + left * 1000
}

/** Seconds until the local `deadlineMs`, never below zero, or null when there is no deadline. */
export function codeSecondsLeft (deadlineMs: number | null, nowMs: number): number | null {
  if (deadlineMs === null) return null
  return Math.max(0, Math.floor((deadlineMs - nowMs) / 1000))
}

/** 299 -> "4:59". */
export function formatCountdown (seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** The line under the code field, or null when the printer gave no expiry (nothing is invented). */
export function codeExpiryLine (left: number | null): string | null {
  if (left === null) return null
  return left > 0
    ? `The code on the printer expires in ${formatCountdown(left)}.`
    : 'The code expired. Read the new code on the printer.'
}
