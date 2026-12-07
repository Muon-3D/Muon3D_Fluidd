/**
 * Pure incident detection, retry schedule, and wording for Control auto-recovery (KAN-9069).
 *
 * No Vue, DOM, or Vuex side effects so every decision rule is directly unit-tested.
 */
import { RESTART_ROWS } from '@/services/system/restart'

export const GRACE_PERIOD_MS = 5_000
export const MAX_ATTEMPTS = 3
export const RETRY_BACKOFF_MS = [0, 15_000, 45_000] as const
export const ATTEMPT_TIMEOUT_MS = 60_000
export const STARTUP_STUCK_MS = 45_000
/** Klippy not connected to Moonraker for this long counts; shorter is an ordinary restart under way. */
export const KLIPPY_DOWN_GRACE_MS = 30_000
export const JITTER_MAX_MS = 2_000
export const COUNTER_RESET_READY_MS = 120_000
export const BACK_AUTO_HIDE_MS = 4_000
export const MOONRAKER_RECONNECT_LIMIT = 3
/** At most this many automatic recovery cycles per printer in any rolling window; further incidents go straight to the manual button. */
export const MAX_CYCLES_PER_WINDOW = 2
export const CYCLE_WINDOW_MS = 30 * 60_000

export type RecoveryAction = 'firmware_restart' | 'klipper_restart' | 'service_restart' | 'reconnect'

export type RecoveryPhase = 'idle' | 'waiting' | 'restarting' | 'back' | 'failed' | 'held'

export type HoldReason = 'estop' | 'thermal' | 'stopped'

export type IncidentKind =
  | 'klippy_shutdown'
  | 'klippy_error_mcu'
  | 'klippy_error'
  | 'klippy_disconnected'
  | 'klippy_startup_stuck'
  | 'moonraker_unreachable'

export interface RecoveryInput {
  klippyState: string;
  klippyConnected: boolean;
  stateMessage: string;
  socketConnected: boolean;
  apiConnected: boolean;
  socketConnecting: boolean;
  /** True once this tab has connected to the current printer at least once. */
  wasConnected: boolean;
  /** True once server.info has answered for the current connection/reset. */
  serverInfoLoaded: boolean;
  /** How long Klippy has been continuously in `startup`, in ms. */
  startupDurationMs: number;
  /** True if the user pressed e-stop in this tab in the last 60 s. */
  recentEstop: boolean;
  /** True if MachineFaultBar is showing a fault that it already resets itself. */
  hasMachineFaultReset: boolean;
  /** Someone stopped the Klipper service on purpose (systemd reports it inactive): never start it on its own. */
  klipperServiceStopped?: boolean;
  /** A software update is under way: services restart as part of it, so nothing is restarted on its own. */
  updating?: boolean;
}

export interface RecoveryIncident {
  kind: IncidentKind;
  action: RecoveryAction;
  /** False for deliberate stops (e-stop or heater/thermal safety): never auto-restart. */
  autoRestart: boolean;
  holdReason: HoldReason | null;
  /** Plain single-line state message from Klipper/Moonraker, or empty string. */
  message: string;
  /** Progress verb phrase, e.g. "Restarting Klipper and the boards". */
  progressVerb: string;
  /** Primary button label, e.g. "Restart Klipper and the boards". */
  buttonLabel: string;
  /** Stable key for the incident class. */
  fingerprint: string;
}

export interface RecoveryCopy {
  progressVerb: string;
  buttonLabel: string;
  confirmTitle: string;
  confirmMessage: string;
}

export interface RecoveryBannerModel {
  phase: RecoveryPhase;
  incident: RecoveryIncident | null;
  attempt: number;
  maxAttempts: number;
  manual: boolean;
  canControl: boolean;
  autoRestartEnabled: boolean;
}

const BOARD_ERROR_RE = /mcu|unable to connect|lost communication|timer too close/i
// Moonraker's printer.emergency_stop makes Klipper shut down with "Shutdown due to webhooks request".
const ESTOP_RE = /m112|emergency|webhooks request/i
const THERMAL_SAFETY_RE = /heater|thermal|temperature|ADC out of range|verify_heater|not heating|thermocouple|max31/i

const KLIPPER_TITLE = RESTART_ROWS.find(r => r.id === 'klipper')?.title ?? 'Restart Klipper'
const BOARDS_TITLE = RESTART_ROWS.find(r => r.id === 'boards')?.title ?? 'Restart Klipper and the boards'

export const VIEWER_NOTE = 'Ask someone who can control this printer to restart it.'
export const MOONRAKER_UNREACHABLE_LINE = "Moonraker isn't answering. If this lasts, turn the printer off and on."

/** Normalizes Klipper's HTML `<br />` and newline state messages into a single clean line. */
export function cleanStateMessage (raw: string | null | undefined): string {
  if (!raw) return ''
  const text = raw
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!text || text.toLowerCase() === 'unknown') return ''
  return text
}

export function isEmergencyStopMessage (message: string): boolean {
  return ESTOP_RE.test(message)
}

export function isThermalSafetyMessage (message: string): boolean {
  return THERMAL_SAFETY_RE.test(message)
}

export function isBoardErrorMessage (message: string): boolean {
  return BOARD_ERROR_RE.test(message)
}

export function actionCopy (action: RecoveryAction): RecoveryCopy {
  switch (action) {
    case 'firmware_restart':
      return {
        progressVerb: 'Restarting Klipper and the boards',
        buttonLabel: BOARDS_TITLE,
        confirmTitle: `${BOARDS_TITLE}?`,
        confirmMessage: 'Restarts Klipper and resets the control boards. The printer must be idle.'
      }
    case 'klipper_restart':
      return {
        progressVerb: 'Restarting Klipper',
        buttonLabel: KLIPPER_TITLE,
        confirmTitle: `${KLIPPER_TITLE}?`,
        confirmMessage: 'Klipper reloads its configuration and restarts. The printer must be idle.'
      }
    case 'service_restart':
      return {
        progressVerb: 'Restarting the Klipper service',
        buttonLabel: 'Restart the Klipper service',
        confirmTitle: 'Restart the Klipper service?',
        confirmMessage: 'Restarts the Klipper host service so Moonraker can reconnect to it.'
      }
    case 'reconnect':
      return {
        progressVerb: 'Reconnecting to Moonraker',
        buttonLabel: 'Reconnect',
        confirmTitle: 'Reconnect to Moonraker?',
        confirmMessage: 'Tries to open the connection to Moonraker again.'
      }
  }
}

/**
 * Pure decision table mapping store facts to a recovery incident, or null when
 * no recovery action applies.
 */
export function detectIncident (input: RecoveryInput): RecoveryIncident | null {
  // MachineFaultBar handles its own resettable faults (e.g. bed_power_fault). Do not double up.
  if (input.hasMachineFaultReset) return null

  // Websocket closed / API unreachable after having been connected.
  if (!input.socketConnected || !input.apiConnected) {
    if (!input.wasConnected) return null
    const copy = actionCopy('reconnect')
    return {
      kind: 'moonraker_unreachable',
      action: 'reconnect',
      autoRestart: true,
      holdReason: null,
      message: '',
      progressVerb: copy.progressVerb,
      buttonLabel: copy.buttonLabel,
      fingerprint: 'moonraker_unreachable'
    }
  }

  // Wait until Moonraker has answered server.info at least once.
  if (!input.serverInfoLoaded) return null
  if (input.updating) return null

  const state = (input.klippyState || '').trim().toLowerCase()
  if (state === 'ready' && input.klippyConnected) return null

  const message = cleanStateMessage(input.stateMessage)

  // Moonraker is up, but Klippy is not connected at all.
  // A restart (anyone's) drops Klippy for a few seconds: only a long drop counts.
  if (!input.klippyConnected || state === 'disconnected') {
    if (input.startupDurationMs < KLIPPY_DOWN_GRACE_MS) return null
    const copy = actionCopy('service_restart')
    const stopped = !!input.klipperServiceStopped
    return {
      kind: 'klippy_disconnected',
      action: 'service_restart',
      autoRestart: !stopped,
      holdReason: stopped ? 'stopped' : null,
      message,
      progressVerb: copy.progressVerb,
      buttonLabel: copy.buttonLabel,
      fingerprint: stopped ? 'klippy_disconnected:stopped' : 'klippy_disconnected'
    }
  }

  // Klippy stuck in startup for 45 s.
  if (state === 'startup') {
    if (input.startupDurationMs < STARTUP_STUCK_MS) return null
    const copy = actionCopy('service_restart')
    return {
      kind: 'klippy_startup_stuck',
      action: 'service_restart',
      autoRestart: true,
      holdReason: null,
      message,
      progressVerb: copy.progressVerb,
      buttonLabel: copy.buttonLabel,
      fingerprint: 'klippy_startup_stuck'
    }
  }

  if (state === 'shutdown' || state === 'error') {
    const isShutdown = state === 'shutdown'
    const isBoard = !isShutdown && isBoardErrorMessage(message)
    const action: RecoveryAction = isShutdown || isBoard ? 'firmware_restart' : 'klipper_restart'
    const kind: IncidentKind = isShutdown
      ? 'klippy_shutdown'
      : isBoard
        ? 'klippy_error_mcu'
        : 'klippy_error'

    let holdReason: HoldReason | null = null
    if (input.recentEstop || isEmergencyStopMessage(message)) {
      holdReason = 'estop'
    } else if (isThermalSafetyMessage(message)) {
      holdReason = 'thermal'
    }

    const copy = actionCopy(action)
    return {
      kind,
      action,
      autoRestart: holdReason === null,
      holdReason,
      message,
      progressVerb: copy.progressVerb,
      buttonLabel: copy.buttonLabel,
      fingerprint: `${kind}:${holdReason ?? 'auto'}`
    }
  }

  return null
}

/**
 * Delay before a given 0-based attempt index (0 => 0 ms, 1 => 15 s, 2 => 45 s),
 * or null when attempts are exhausted.
 */
export function backoffDelayMs (attemptIndex: number): number | null {
  if (attemptIndex < 0 || attemptIndex >= MAX_ATTEMPTS) return null
  return RETRY_BACKOFF_MS[attemptIndex]
}

/** Adds 0..2 s random jitter so multiple clients don't fire at the exact same instant. */
export function delayWithJitter (baseMs: number, random: () => number = Math.random): number {
  const raw = random()
  const r = Number.isFinite(raw) ? Math.max(0, Math.min(1, raw)) : 0
  return baseMs + Math.round(r * JITTER_MAX_MS)
}

/** Whether a client may send the recovery action for this incident. */
export function canRunAction (incident: RecoveryIncident | null, canControl: boolean): boolean {
  if (!incident) return false
  if (incident.action === 'reconnect') return true
  return canControl
}

/** Primary text shown in the top banner and notification description. */
export function bannerText (state: RecoveryBannerModel): string {
  const { phase, incident, attempt, maxAttempts, manual, autoRestartEnabled } = state
  if (phase === 'idle') return ''

  if (phase === 'back') {
    return incident?.kind === 'moonraker_unreachable' ? 'Moonraker is back.' : 'Klipper is back.'
  }

  if (!incident) return ''
  const msg = incident.message

  if (incident.kind === 'moonraker_unreachable') {
    if (phase === 'restarting') {
      return manual
        ? 'Reconnecting to Moonraker…'
        : `Reconnecting to Moonraker… (try ${Math.max(1, attempt)} of ${maxAttempts})`
    }
    if (phase === 'failed') return MOONRAKER_UNREACHABLE_LINE
    return 'Moonraker stopped answering. Reconnecting…'
  }

  const stoppedPrefix = msg ? `Klipper stopped: ${msg}.` : 'Klipper stopped.'

  if (phase === 'waiting') {
    return `${stoppedPrefix} ${incident.progressVerb} shortly…`
  }

  if (phase === 'restarting') {
    if (manual) {
      return `${incident.progressVerb}…`
    }
    const n = Math.max(1, Math.min(attempt || 1, maxAttempts))
    return `${stoppedPrefix} ${incident.progressVerb}… (try ${n} of ${maxAttempts})`
  }

  if (phase === 'held') {
    if (incident.holdReason === 'estop') {
      return "Stopped by the emergency stop. Restart when you're ready."
    }
    if (incident.holdReason === 'stopped') {
      return "Klipper's service was stopped. Start it again when you're ready."
    }
    if (incident.holdReason === 'thermal') {
      return msg
        ? `Stopped by a heater or thermal safety fault: ${msg}. Restart when you're ready.`
        : "Stopped by a heater or thermal safety fault. Restart when you're ready."
    }
    if (!autoRestartEnabled) {
      return `${stoppedPrefix} Automatic restart is off.`
    }
    return stoppedPrefix
  }

  if (phase === 'failed') {
    if (attempt === 0) {
      return msg
        ? `Klipper keeps stopping, so automatic restarts are paused: ${msg}`
        : 'Klipper keeps stopping, so automatic restarts are paused.'
    }
    return msg
      ? `Klipper didn't come back after ${maxAttempts} tries: ${msg}`
      : `Klipper didn't come back after ${maxAttempts} tries.`
  }

  return stoppedPrefix
}

/** Short heading for the bell notification entry. */
export function notificationTitle (state: RecoveryBannerModel): string {
  const { phase, incident } = state
  if (!incident) return 'Klipper stopped'
  if (incident.kind === 'moonraker_unreachable') return "Moonraker isn't answering"
  if (phase === 'failed') return "Klipper didn't come back"
  if (phase === 'held') {
    if (incident.holdReason === 'estop') return 'Emergency stop'
    if (incident.holdReason === 'thermal') return 'Heater or thermal safety stop'
    if (incident.holdReason === 'stopped') return 'Klipper service stopped'
    return 'Klipper stopped'
  }
  if (phase === 'restarting') return incident.progressVerb
  return 'Klipper stopped'
}
