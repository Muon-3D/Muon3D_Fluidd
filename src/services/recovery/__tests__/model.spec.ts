import { describe, expect, it } from 'vitest'
import {
  ATTEMPT_TIMEOUT_MS,
  BACK_AUTO_HIDE_MS,
  COUNTER_RESET_READY_MS,
  GRACE_PERIOD_MS,
  JITTER_MAX_MS,
  MAX_ATTEMPTS,
  MOONRAKER_UNREACHABLE_LINE,
  RETRY_BACKOFF_MS,
  STARTUP_STUCK_MS,
  actionCopy,
  backoffDelayMs,
  bannerText,
  canRunAction,
  cleanStateMessage,
  delayWithJitter,
  detectIncident,
  type RecoveryInput
} from '../model'
import { ESTOP_HOLD_WINDOW_MS, noteEmergencyStop, resetEmergencyStop, wasEmergencyStopRecent } from '../estop'

function readyInput (over: Partial<RecoveryInput> = {}): RecoveryInput {
  return {
    klippyState: 'ready',
    klippyConnected: true,
    stateMessage: 'Printer is ready',
    socketConnected: true,
    apiConnected: true,
    socketConnecting: false,
    wasConnected: true,
    serverInfoLoaded: true,
    startupDurationMs: 0,
    recentEstop: false,
    hasMachineFaultReset: false,
    ...over
  }
}

describe('recovery model — incident detection', () => {
  it('returns null when printer is ready', () => {
    expect(detectIncident(readyInput())).toBeNull()
  })

  it('returns null before server.info has loaded', () => {
    expect(detectIncident(readyInput({ serverInfoLoaded: false, klippyConnected: false, klippyState: '' }))).toBeNull()
  })

  it('returns null on initial connect before ever connecting', () => {
    expect(detectIncident(readyInput({ socketConnected: false, apiConnected: false, wasConnected: false }))).toBeNull()
  })

  it('returns null when MachineFaultBar already handles a resettable fault', () => {
    expect(detectIncident(readyInput({
      klippyState: 'shutdown',
      stateMessage: "MCU 'mcu' shutdown: Timer too close",
      hasMachineFaultReset: true
    }))).toBeNull()
  })

  it('maps klippy shutdown to printer.firmware_restart', () => {
    const inc = detectIncident(readyInput({
      klippyState: 'shutdown',
      stateMessage: "MCU 'mcu' shutdown: Timer too close"
    }))
    expect(inc).toMatchObject({
      kind: 'klippy_shutdown',
      action: 'firmware_restart',
      autoRestart: true,
      holdReason: null,
      progressVerb: 'Restarting Klipper and the boards',
      buttonLabel: 'Restart Klipper and the boards'
    })
  })

  it.each([
    "MCU 'mcu' shutdown: Timer too close",
    'Unable to connect',
    "Lost communication with MCU 'toolhead'",
    'Timer too close',
    'mcu protocol error'
  ])('maps klippy error pointing at a board (%s) to printer.firmware_restart', (stateMessage) => {
    const inc = detectIncident(readyInput({ klippyState: 'error', stateMessage }))
    expect(inc).toMatchObject({
      kind: 'klippy_error_mcu',
      action: 'firmware_restart',
      autoRestart: true,
      holdReason: null,
      progressVerb: 'Restarting Klipper and the boards'
    })
  })

  it('maps non-MCU klippy error to printer.restart', () => {
    const inc = detectIncident(readyInput({
      klippyState: 'error',
      stateMessage: "Option 'foo' is not valid in section 'bar'"
    }))
    expect(inc).toMatchObject({
      kind: 'klippy_error',
      action: 'klipper_restart',
      autoRestart: true,
      holdReason: null,
      progressVerb: 'Restarting Klipper',
      buttonLabel: 'Restart Klipper'
    })
  })

  it('maps klippy_connected false to machine.services.restart { service: klipper }', () => {
    const inc = detectIncident(readyInput({
      klippyState: 'disconnected',
      klippyConnected: false,
      startupDurationMs: 30_000,
      stateMessage: 'Klippy not connected.'
    }))
    expect(inc).toMatchObject({
      kind: 'klippy_disconnected',
      action: 'service_restart',
      autoRestart: true,
      holdReason: null,
      progressVerb: 'Restarting the Klipper service',
      buttonLabel: 'Restart the Klipper service'
    })
  })

  it('maps klippy_state disconnected even if klippy_connected is true to service_restart', () => {
    const inc = detectIncident(readyInput({
      klippyState: 'disconnected',
      klippyConnected: true,
      startupDurationMs: 30_000
    }))
    expect(inc?.action).toBe('service_restart')
  })

  it('leaves a short Klippy drop alone: an ordinary restart is under way (< 30 s)', () => {
    expect(detectIncident(readyInput({ klippyState: 'disconnected', klippyConnected: false, startupDurationMs: 29_999 }))).toBeNull()
  })

  it('holds, and never starts on its own, a Klipper service someone stopped', () => {
    const inc = detectIncident(readyInput({ klippyState: 'disconnected', klippyConnected: false, startupDurationMs: 30_000, klipperServiceStopped: true }))
    expect(inc).toMatchObject({ kind: 'klippy_disconnected', action: 'service_restart', autoRestart: false, holdReason: 'stopped' })
  })

  it('restarts nothing while a software update runs', () => {
    expect(detectIncident(readyInput({ klippyState: 'shutdown', stateMessage: "MCU 'mcu' shutdown: Timer too close", updating: true }))).toBeNull()
    expect(detectIncident(readyInput({ klippyState: 'disconnected', klippyConnected: false, startupDurationMs: 60_000, updating: true }))).toBeNull()
  })

  it('ignores normal startup (< 45 s) and restarts service once stuck in startup for 45 s', () => {
    expect(detectIncident(readyInput({ klippyState: 'startup', startupDurationMs: STARTUP_STUCK_MS - 1 }))).toBeNull()
    const stuck = detectIncident(readyInput({ klippyState: 'startup', startupDurationMs: STARTUP_STUCK_MS }))
    expect(stuck).toMatchObject({
      kind: 'klippy_startup_stuck',
      action: 'service_restart',
      autoRestart: true,
      progressVerb: 'Restarting the Klipper service'
    })
  })

  it('maps closed websocket (after having connected) to reconnect', () => {
    const inc = detectIncident(readyInput({
      socketConnected: false,
      apiConnected: true,
      wasConnected: true
    }))
    expect(inc).toMatchObject({
      kind: 'moonraker_unreachable',
      action: 'reconnect',
      autoRestart: true,
      buttonLabel: 'Reconnect'
    })
  })

  it.each([
    'Shutdown due to M112 command',
    'Shutdown due to webhooks request',
    'SHUTDOWN DUE TO WEBHOOKS REQUEST',
    'Emergency stop triggered',
    'shutdown: m112'
  ])('holds emergency stop shutdown (%s) and never auto-restarts', (stateMessage) => {
    const inc = detectIncident(readyInput({ klippyState: 'shutdown', stateMessage }))
    expect(inc).toMatchObject({
      action: 'firmware_restart',
      autoRestart: false,
      holdReason: 'estop'
    })
  })

  it('holds shutdown when user pressed e-stop in this tab recently', () => {
    const inc = detectIncident(readyInput({
      klippyState: 'shutdown',
      stateMessage: 'Klipper shutdown',
      recentEstop: true
    }))
    expect(inc).toMatchObject({
      action: 'firmware_restart',
      autoRestart: false,
      holdReason: 'estop'
    })
  })

  it.each([
    'Heater extruder not heating at expected rate',
    'Thermal runaway detected',
    'Extruder temperature exceeded max_temp',
    'ADC out of range',
    'verify_heater heater_bed failed',
    'Bed not heating as expected'
  ])('holds heater or thermal safety fault (%s) and never auto-restarts', (stateMessage) => {
    const inc = detectIncident(readyInput({ klippyState: 'shutdown', stateMessage }))
    expect(inc).toMatchObject({
      action: 'firmware_restart',
      autoRestart: false,
      holdReason: 'thermal'
    })
  })

  it('cleans HTML line breaks and Unknown placeholder in state messages', () => {
    expect(cleanStateMessage('Line 1<br />Line 2\n  Line 3')).toBe('Line 1 Line 2 Line 3')
    expect(cleanStateMessage('Unknown')).toBe('')
    expect(cleanStateMessage('')).toBe('')
  })
})

describe('recovery model — backoff schedule, jitter, and e-stop window', () => {
  it('defines bounded 3-attempt schedule: 5 s grace, 0 s / 15 s / 45 s backoff, 60 s timeout, 2 min ready reset, 4 s back auto-hide', () => {
    expect(GRACE_PERIOD_MS).toBe(5_000)
    expect(MAX_ATTEMPTS).toBe(3)
    expect(RETRY_BACKOFF_MS).toEqual([0, 15_000, 45_000])
    expect(ATTEMPT_TIMEOUT_MS).toBe(60_000)
    expect(COUNTER_RESET_READY_MS).toBe(120_000)
    expect(BACK_AUTO_HIDE_MS).toBe(4_000)
    expect(backoffDelayMs(0)).toBe(0)
    expect(backoffDelayMs(1)).toBe(15_000)
    expect(backoffDelayMs(2)).toBe(45_000)
    expect(backoffDelayMs(3)).toBeNull()
    expect(backoffDelayMs(-1)).toBeNull()
  })

  it('adds 0 to 2 s of jitter', () => {
    expect(delayWithJitter(15_000, () => 0)).toBe(15_000)
    expect(delayWithJitter(15_000, () => 0.5)).toBe(15_000 + JITTER_MAX_MS / 2)
    expect(delayWithJitter(15_000, () => 1)).toBe(15_000 + JITTER_MAX_MS)
  })

  it('tracks recent e-stop within 60 s window', () => {
    resetEmergencyStop()
    expect(wasEmergencyStopRecent(10_000)).toBe(false)
    noteEmergencyStop(10_000)
    expect(wasEmergencyStopRecent(10_000 + ESTOP_HOLD_WINDOW_MS)).toBe(true)
    expect(wasEmergencyStopRecent(10_000 + ESTOP_HOLD_WINDOW_MS + 1)).toBe(false)
    resetEmergencyStop()
  })
})

describe('recovery model — banner wording & permissions', () => {
  it('formats restarting, back, failed, held, and Moonraker unreachable text', () => {
    const shutdown = detectIncident(readyInput({
      klippyState: 'shutdown',
      stateMessage: "MCU 'mcu' shutdown: Timer too close"
    }))!
    expect(bannerText({
      phase: 'restarting',
      incident: shutdown,
      attempt: 2,
      maxAttempts: 3,
      manual: false,
      canControl: true,
      autoRestartEnabled: true
    })).toBe("Klipper stopped: MCU 'mcu' shutdown: Timer too close. Restarting Klipper and the boards… (try 2 of 3)")

    expect(bannerText({
      phase: 'back',
      incident: shutdown,
      attempt: 1,
      maxAttempts: 3,
      manual: false,
      canControl: true,
      autoRestartEnabled: true
    })).toBe('Klipper is back.')

    expect(bannerText({
      phase: 'failed',
      incident: shutdown,
      attempt: 3,
      maxAttempts: 3,
      manual: false,
      canControl: true,
      autoRestartEnabled: true
    })).toBe("Klipper didn't come back after 3 tries: MCU 'mcu' shutdown: Timer too close")

    const estop = detectIncident(readyInput({
      klippyState: 'shutdown',
      stateMessage: 'Shutdown due to M112 command'
    }))!
    expect(bannerText({
      phase: 'held',
      incident: estop,
      attempt: 0,
      maxAttempts: 3,
      manual: false,
      canControl: true,
      autoRestartEnabled: true
    })).toBe("Stopped by the emergency stop. Restart when you're ready.")

    const moonraker = detectIncident(readyInput({ socketConnected: false }))!
    expect(bannerText({
      phase: 'failed',
      incident: moonraker,
      attempt: 3,
      maxAttempts: 3,
      manual: false,
      canControl: false,
      autoRestartEnabled: true
    })).toBe(MOONRAKER_UNREACHABLE_LINE)

    expect(canRunAction(shutdown, false)).toBe(false)
    expect(canRunAction(shutdown, true)).toBe(true)
    expect(canRunAction(moonraker, false)).toBe(true)
    expect(actionCopy('service_restart').buttonLabel).toBe('Restart the Klipper service')
  })
})
