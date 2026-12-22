export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
export const MIN_PASSWORD = 8
export const MAX_NAME = 64
export const MIN_AGE = 13
export const MAX_AGE = 120

export function validEmail (value: string): boolean {
  const trimmed = value.trim()
  return trimmed.length <= 254 && EMAIL_PATTERN.test(trimmed)
}

export function validName (value: string): boolean {
  const length = value.trim().length
  return length >= 1 && length <= MAX_NAME
}

/** '' when the age is fine, else the SPEC 7.16 message. */
export function ageError (value: string): string {
  const text = value.trim()
  if (!text) return 'Enter your age.'
  if (!/^\d+$/.test(text)) return 'Enter your age.'
  const age = Number(text)
  if (age < MIN_AGE) return 'You must be 13 or older to use MUON3D.'
  return age > MAX_AGE ? 'Enter your age.' : ''
}

/** SPEC 7.16 StrengthMeter: advice only, the server rule is 8 characters. */
export function strengthScore (password: string): 0 | 1 | 2 | 3 | 4 {
  const length = password.length
  if (length < MIN_PASSWORD) return 0
  let score = length >= 20 ? 4 : length >= 16 ? 3 : length >= 12 ? 2 : 1
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter(pattern => pattern.test(password)).length
  if (kinds >= 3 && length >= 12) score++
  return Math.min(4, score) as 0 | 1 | 2 | 3 | 4
}

export const strengthHints = [
  'Use at least 8 characters.',
  'Weak. A longer phrase is stronger.',
  'Fair. A longer phrase is stronger.',
  'Good. A longer phrase is stronger.',
  'Strong.'
] as const

/** First whitespace-separated token, at most 40 characters; '' when there is none. */
export function firstName (name: string): string {
  return (name.trim().split(/\s+/)[0] ?? '').slice(0, 40)
}

export interface SignupDraft {
  name: string
  email: string
  age: string
  /** Set by "Change" on the verify screen: submitting replaces the unverified address instead of signing up again. */
  replaceEmail: boolean
}

// Page memory only. Never storage, never the URL; the password is not kept at all.
let draft: SignupDraft | null = null

export function getSignupDraft (): SignupDraft | null {
  return draft
}

export function setSignupDraft (next: SignupDraft | null) {
  draft = next
}

window.addEventListener('pagehide', () => { draft = null })

let verifyNotice = ''

/** A one-shot info line for the verify screen (SPEC 7.17 not_unverified). */
export function setVerifyNotice (text: string) {
  verifyNotice = text
}

export function takeVerifyNotice (): string {
  const text = verifyNotice
  verifyNotice = ''
  return text
}

let welcomeNotice = ''

/** A one-shot info line for the welcome screen (KAN-12420: the address turned out to be verified already). */
export function setWelcomeNotice (text: string) {
  welcomeNotice = text
}

export function takeWelcomeNotice (): string {
  const text = welcomeNotice
  welcomeNotice = ''
  return text
}
