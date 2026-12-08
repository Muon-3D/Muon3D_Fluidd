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

/** The printer's clock is not set before this (a CM4 has no RTC), so a countdown against it is not shown. */
const CLOCK_SANE_AFTER_MS = Date.UTC(2025, 0, 1)

/**
 * Seconds until `expiresAt` (Unix seconds), never below zero, or null when there is no expiry or this browser's
 * clock cannot be trusted.
 */
export function codeSecondsLeft (expiresAt: unknown, nowMs: number): number | null {
  if (typeof expiresAt !== 'number' || !Number.isFinite(expiresAt) || nowMs < CLOCK_SANE_AFTER_MS) return null
  return Math.max(0, Math.floor(expiresAt - nowMs / 1000))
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
