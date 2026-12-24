/**
 * The longest each way of connecting may take in the suite, with the stand-in printer, from the person's press (or the
 * page load) to live readings. These limits only go down. Raising one means the way got slower: CONNECTIONS.md has to
 * say why, in the same pull request (tools/connections-guard.mjs).
 *
 * They are not what a person waits for on a real network: the stand-in answers at once. They catch a new wait, a
 * timeout that moved in front of a step, or a way that now tries something else first.
 */
export const BUDGET_MS = {
  secureNameFromList: 1500,
  secureNameReload: 6000,
  cloudFromList: 2500,
  bluetoothAgain: 3000,
  askBeforeUnencrypted: 8000,
  unencryptedAfterYes: 3000,
  printersOwnPage: 6000,
  backAfterRestart: 15000,
  nothingAnswers: 30000
} as const
