/**
 * Published September text stays paired with its original version.
 * Prepared October text is generated from models docs/promise.md into
 * profile-promise.ts. Select the service's exact known version (MSV-3).
 * Update the phone and public customer page to the same words before rollout.
 *
 * Control and the model service are released separately, so keep every text we
 * have shipped: the live service may still ask for an older one (KAN-12605).
 */
import { PROFILE_PROMISE, PROFILE_PROMISE_VERSION } from './profile-promise'
import { PROMISE_2026_10_13, PROMISE_2026_10_13_LINES } from './promise-2026-10-13'

export const PROMISE_VERSION = '2026-09-26'

/**
 * May the Library turn on by itself when a signed-in person opens it? That
 * records their agreement without showing them the words, and an agreement
 * can't be taken back, so it stays off until Jack decides it (KAN-12605).
 */
export const LIBRARY_TURNS_ON_BY_ITSELF: boolean = false

export const PROMISE_TITLE = 'Keep your models in your account'

export const PROMISE_LINES: readonly string[] = [
  'Muon3D stores the models you add to the Library, so they appear on each phone where you sign in.',
  'We store each file, its name, and where it came from.',
  'You can delete a model at any time, and we delete it at once.',
  'If you turn this off, we delete your stored models after 30 days.',
  'Your printer does not need this, and your models stay on this phone either way.'
]

// Both texts in full, public. muon3d.com/privacy/model-services was linked before and never existed (KAN-12616).
export const PROMISE_URL = 'https://accounts.muon3d.com/legal/library'

/** The promise in one paragraph, as the slicer's card shows it. */
export const PROMISE_SUMMARY = `${PROMISE_TITLE}. ${PROMISE_LINES.join(' ')}`

function promiseLines (version: string): readonly string[] | null {
  switch (version) {
    case PROFILE_PROMISE_VERSION: return PROFILE_PROMISE
    case PROMISE_2026_10_13: return PROMISE_2026_10_13_LINES
    case PROMISE_VERSION: return PROMISE_LINES
    default: return null
  }
}

/** Select only text bundled with this client, never relabel another version. */
export function libraryPromise (version: string | null) {
  if (!version) return null
  const lines = promiseLines(version)
  return lines ? { version, lines, summary: `${PROMISE_TITLE}. ${lines.join(' ')}`, url: PROMISE_URL } : null
}
