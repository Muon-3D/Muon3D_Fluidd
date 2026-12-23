import type { AuxUpdateStatus } from './model'

/**
 * Why a check or an install didn't work, in the words people read. The
 * printer names its reasons with codes, and its own messages carry them; a
 * code is only ever shown small, for support. One table for every place, so
 * they all say the same (KAN-13073).
 */
export interface UpdateError {
  kind?: string | null;
  message?: string | null;
  occurred_at?: string | null;
  /** The code on its own, from printers that send it; older ones only have it inside `message`. */
  reason?: string | null;
}

export interface Reason {
  text: string;
  /** The line above it, where the usual one would not be true. */
  title?: string;
}

export const CHECK_FAILED = "Couldn't check for updates."
export const INSTALL_FAILED = "The update didn't install."
export const NOTHING_TO_INSTALL = 'No update to install.'

const AGAIN = 'Try again. If it happens again, contact support.'

const unreachable: Reason = { text: "Couldn't reach the update service. Try again." }
const unfinished: Reason = { text: "The printer couldn't finish the check. Try again." }
const noAnswerYet: Reason = { text: "The printer has no answer yet. That can take a few minutes after it's switched on." }
const silent: Reason = { text: "The printer's update service isn't answering. Try again in a few minutes." }
const notSetUp: Reason = { text: "This printer isn't set up for updates yet. Keep it switched on and online. If this doesn't change, contact support." }
const notAvailable: Reason = { text: "This version isn't available for this printer right now. Try again later." }
const notVerified: Reason = { text: `The printer couldn't confirm that the update is genuine, so it didn't use it. ${AGAIN}` }
const doesNotFit: Reason = { text: "This version can't be installed on this printer. Contact support." }
const tooOld: Reason = { text: 'The software on this printer is too old for this version. Contact support.' }
const stopped: Reason = { text: `The printer stopped the update and didn't say why. ${AGAIN}` }
const clock: Reason = { text: "The printer isn't sure of the time yet. Keep it online for a few minutes, then try again." }
const changed: Reason = { text: 'The update changed before it could install. Check again.' }
const needsHelp: Reason = { text: 'The printer needs help before it can update again. Contact support.' }

export const REASONS: Readonly<Record<string, Reason>> = {
  fleet_unreachable: unreachable,
  no_network: unreachable,
  io: unfinished,
  check_unfinished: unfinished,
  not_resolved: noAnswerYet,
  verifier_unavailable: noAnswerYet,
  fleet_unavailable: silent,
  agent_silent: silent,
  not_set_up: notSetUp,
  not_commissioned: notSetUp,
  channel_not_set: notSetUp,
  channel_retired: notSetUp,
  // Printers that can't tell the two apart: both are named, neither is claimed.
  update_service_unreachable: { text: "The printer got no answer about updates. It may be offline, or not set up for updates yet. Check its internet connection. If it's online, contact support." },
  unpromoted: notAvailable,
  no_assignment: notAvailable,
  no_offer: notAvailable,
  target_expired: notAvailable,
  withdrawn: notAvailable,
  bad_signature: notVerified,
  threshold: notVerified,
  metadata_expired: notVerified,
  metadata_rollback: notVerified,
  mix_and_match: notVerified,
  size_cap: notVerified,
  bundle_refused: notVerified,
  blob_mismatch: notVerified,
  cms_invalid: notVerified,
  cms_signer: notVerified,
  config_signature: notVerified,
  director_signature: notVerified,
  request_signature: notVerified,
  response_signature: notVerified,
  header_hash: notVerified,
  hardware: doesNotFit,
  hardware_id: doesNotFit,
  flavour: doesNotFit,
  channel_not_allowed: doesNotFit,
  unsupported_bundle: doesNotFit,
  downgrade: doesNotFit,
  floor_jump: doesNotFit,
  below_floor: doesNotFit,
  counter_not_newer: doesNotFit,
  min_agent_version: tooOld,
  agent_too_old: tooOld,
  downgrade_blocked: { title: NOTHING_TO_INSTALL, text: 'The version on offer is older than the one on this printer.' },
  no_flavour_build: { title: NOTHING_TO_INSTALL, text: "There's no version for this printer yet." },
  version_failed_here: { title: INSTALL_FAILED, text: "This version didn't work on this printer before, so the printer won't install it by itself again." },
  no_slot_record: { text: "This printer can't install the update by itself. Contact support." },
  worker_refused: stopped,
  unknown: stopped,
  network: { text: "The download was cut off. Check the printer's internet connection, then try again." },
  grant_expired: { text: 'The update took too long to start. Try again.' },
  server_time: clock,
  time_untrusted: clock,
  interrupted: { text: 'The update was cut short before it finished. Try again.' },
  target_mismatch: changed,
  unknown_target: changed,
  disk_full: { text: "There isn't enough space on the printer for the update. Contact support." },
  write_failed: { text: `The printer couldn't save the update. ${AGAIN}` },
  recovery_required: needsHelp,
  floor_missing: needsHelp,
  no_payload_hash: needsHelp,
  commit: { title: "Couldn't confirm the update.", text: "The printer couldn't confirm that the new version works. It may go back to the version it had when it restarts." }
}

const CODE = /^[a-z][a-z0-9_]{0,63}$/

/** Kinds that only say what the printer was doing. */
const NO_REASON = ['install', 'update_check', 'fleet_refused', 'build_info']

const known = (code: string): boolean => Object.prototype.hasOwnProperty.call(REASONS, code)

/** The code for an error: the printer's own, else the one inside its message, else its kind. "unknown" when there is none. */
export function reasonCode (error: UpdateError | null | undefined): string {
  const said = error?.reason
  if (typeof said === 'string' && said) return CODE.test(said) ? said : 'unknown'
  const message = typeof error?.message === 'string' ? error.message : ''
  const kind = typeof error?.kind === 'string' && CODE.test(error.kind) ? error.kind : ''
  if (/^install interrupted\b/i.test(message)) return 'interrupted'
  // "… answered 409 (code)" or "…: code", at the very end.
  const inside = /(?:\(([a-z][a-z0-9_]*)\)|: ([a-z][a-z0-9_]*))$/.exec(message)
  const code = inside?.[1] ?? inside?.[2] ?? ''
  if (code && (known(code) || kind === 'fleet_refused')) return code
  // The same kind for two things: the service on the printer didn't answer, or the one on the internet didn't.
  if (kind === 'update_service_unreachable' && /\bagent\b/i.test(message)) return 'agent_silent'
  return kind && !NO_REASON.includes(kind) ? kind : 'unknown'
}

/** The words for a code. A failed check never says that an update was stopped. */
export function reasonFor (code: string, check = false): Reason {
  const reason = known(code) ? REASONS[code] : REASONS.unknown
  return check && reason === stopped ? unfinished : reason
}

/**
 * The printer has no record of what any of its system slots hold (true of one
 * that was never updated): it then ends every update before the first byte. Any
 * other printer can answer the same for a passing reason, so this is what
 * tells them apart.
 */
export function noSlotRecord (status: AuxUpdateStatus): boolean {
  const system = Object.entries(status.system_info?.slots ?? {}).filter(([name]) => name.startsWith('system'))
  return system.length > 0 && system.every(([, slot]) => !!slot && 'size' in slot && slot.size === null)
}
