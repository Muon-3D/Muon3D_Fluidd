/**
 * The longest each way of connecting may take in the suite, with the stand-in printer, from the person's press (or the
 * page load) to live readings. These limits only go down. Raising one means the way got slower: CONNECTIONS.md has to
 * say why, in the same pull request (tools/connections-guard.mjs).
 *
 * The first values are set from the slowest of the three browsers on GitHub's machines, with the development server.
 * They are not what a person waits for on a real network: the stand-in answers at once. They catch a new wait, a
 * timeout that moved in front of a step, or a way that now tries something else first.
 */
export const BUDGET_MS = {
  secureNameFromList: 8000,
  secureNameReload: 15000,
  cloudFromList: 2500,
  bluetoothAgain: 8000,
  askBeforeUnencrypted: 15000,
  unencryptedAfterYes: 8000,
  printersOwnPage: 20000,
  backAfterRestart: 15000,
  nothingAnswers: 30000,
  /** From a press on the stop to the printer, in the middle of a search of the network (KAN-14142). */
  pressWhileSearching: 2000
} as const
