import { describe, it, expect } from 'vitest'
import {
  RESTART_ROWS, askOnSystemPage, atPrinterLine, hostConnectionKey, syncHostRefusal, canStopService, clearHostOff, hostPower, isRefusal, markHostOff, markHostRefused, needsCooling, printStopWarning, restartLayout, runningLine, serviceLog, shutdownHeatLine, takeAsked, took, yesInTime, ANSWER_TOO_LATE, UNKNOWN_PRINT_WARNING, YES_LASTS_MS, YES_WAITS_MS, hotRestartLine
} from '../restart'
import { RESTART_WORDS } from '../printer-restart'

describe('System restart rows', () => {
  it('are Restart and Shut down, with the two Klipper restarts under Advanced', () => {
    const { main, advanced } = restartLayout(true)
    expect(main.map(r => r.title)).toEqual(['Restart', 'Shut down'])
    expect(advanced.map(r => r.title)).toEqual(['Restart Klipper', 'Restart Klipper and the boards'])
    expect(RESTART_ROWS.filter(r => r.danger).map(r => r.id)).toEqual(['shutdown'])
    expect([...main, ...advanced]).toHaveLength(RESTART_ROWS.length)
  })

  it('in a container are the Klipper restarts alone, with nothing tucked away', () => {
    const { main, advanced } = restartLayout(false)
    expect(main.map(r => r.id)).toEqual(['klipper', 'boards'])
    expect(advanced).toEqual([])
  })

  it("KAN-15200: never refuses because of a print, a pause or an unknown state ('it should never block if I want to restart klipper, it should just prompt me')", () => {
    expect(UNKNOWN_PRINT_WARNING).toBe("We can't tell if it's printing. A print would stop and couldn't be resumed.")
    expect(RESTART_WORDS.note).toBe('When a print would stop, Restart, Shut down and the Klipper restarts ask first and say so.')
    expect(ANSWER_TOO_LATE).toBe('Nothing was sent: the answer came too late. Press it again.')
    expect(YES_LASTS_MS).toBe(3000)
  })

  it('KAN-15200: the yes takes nothing for 600 ms after its question appears', () => {
    expect(YES_WAITS_MS).toBe(600)
  })

  it('KAN-15200: names a hot nozzle before a restart, rounded, and nothing for a cool or unread one', () => {
    expect(hotRestartLine(209.6)).toBe('The nozzle is still at 210 °C. Its cooling fan can stop while the printer restarts.')
    expect(hotRestartLine(50)).toMatch(/^The nozzle is still at 50 °C/)
    expect(hotRestartLine(49.9)).toBe('')
    expect(hotRestartLine(null)).toBe('')
    expect(hotRestartLine(Number.NaN)).toBe('')
  })

  it('KAN-15200: a yes is sent within 3 s or not at all', () => {
    expect(yesInTime(1000, 1000 + 2999)).toBe(true)
    expect(yesInTime(1000, 1000 + 3001)).toBe(false)
  })

  it('warn that a restart during a print stops it, and where', () => {
    expect(printStopWarning('M1_bracket.gcode', 0.44)).toBe("M1_bracket stops at 44% and can't be resumed. The heaters turn off.")
    expect(printStopWarning(null, null)).toBe("The print stops and can't be resumed. The heaters turn off.")
  })

  it('say how long it took and how long it usually takes', () => {
    expect(took(8200)).toBe('took 8 s')
    expect(took(72_000)).toBe('took 1 min 12 s')
    expect(runningLine(10)).toBe('Usually 10 s. Controls come back when it answers.')
    expect(runningLine(120)).toMatch(/Usually 2–3 min/)
  })

  it('shut down shows the hotend, and waits to cool it at 50 °C and above', () => {
    expect(shutdownHeatLine(34)).toBe('Hotend is 34 °C: safe to shut down.')
    expect(shutdownHeatLine(49.9)).toBe('Hotend is 50 °C: safe to shut down.')
    expect(shutdownHeatLine(50)).toMatch(/the fan cools it below 50 °C first/)
    expect(shutdownHeatLine(50.1)).toMatch(/the fan cools it below 50 °C first/)
    expect(shutdownHeatLine(62)).toMatch(/the fan cools it below 50 °C first/)
    expect(shutdownHeatLine(null)).toBe('')
    expect(shutdownHeatLine(Number.NaN)).toBe('')
    expect(shutdownHeatLine(Number.POSITIVE_INFINITY)).toBe('')
    expect(needsCooling(49.9)).toBe(false)
    expect(needsCooling(50)).toBe(true)
    expect(needsCooling(50.1)).toBe(true)
    expect(needsCooling(51)).toBe(true)
    expect(needsCooling(null)).toBe(false)
    expect(needsCooling(Number.NaN)).toBe(false)
    expect(needsCooling(Number.POSITIVE_INFINITY)).toBe(false)
  })

  it('has no Stop for Moonraker, nor for Muon link while away', () => {
    expect(canStopService('moonraker', false)).toBe(false)
    expect(canStopService('muon-link', false)).toBe(true)
    expect(canStopService('muon-link', true)).toBe(false)
    expect(canStopService('klipper', true)).toBe(true)
  })

  it('knows the log of the programs that write one', () => {
    expect(serviceLog('klipper')).toBe('klippy.log')
    expect(serviceLog('moonraker')).toBe('moonraker.log')
    expect(serviceLog('timelapse')).toBeNull()
  })

  it('remembers that the computer was shut down from here', () => {
    markHostOff(1000)
    expect(hostPower.offAt).toBe(1000)
    clearHostOff()
    expect(hostPower.offAt).toBeNull()
  })
})

describe('a restart asked for outside the System page (KAN-13065)', () => {
  it('is taken up once, and not by a page that is opened later for something else', () => {
    askOnSystemPage('computer', 1000)
    expect(takeAsked(2000)).toBe('computer')
    expect(takeAsked(2000)).toBeNull()
    askOnSystemPage('shutdown', 1000)
    expect(takeAsked(12_000)).toBeNull()
    expect(takeAsked(1001)).toBeNull()
  })
})

describe('a restart the printer refuses over this connection (KAN-13070)', () => {
  it('says where it can be done, in the words the page agreed', () => {
    expect(atPrinterLine('managed')).toBe('At the printer or on its Wi-Fi')
    // Over WebTransport the person is on that Wi-Fi already: what works is the printer or its own address.
    expect(atPrinterLine('wt')).toBe('At the printer, or open Control at its own address')
    expect(atPrinterLine('wt')).not.toContain('Wi-Fi')
  })
  it('only a 401 or 403 is a refusal: a printer that does not answer is not one', () => {
    expect(isRefusal({ code: 403 })).toBe(true)
    expect(isRefusal({ code: 401 })).toBe(true)
    expect(isRefusal({ code: 500 })).toBe(false)
    expect(isRefusal({ code: -32601 })).toBe(false)
    expect(isRefusal(undefined)).toBe(false)
    expect(isRefusal({ message: 'muon-link policy refused this request: not on the remote allowlist' })).toBe(true)
  })
  it('is kept for that connection only', () => {
    markHostRefused('https://a.invalid|printer-a')
    expect(hostPower.refusedOn).toBe('https://a.invalid|printer-a')
    expect(hostPower.refusedOn === 'https://a.invalid|printer-b').toBe(false)
    hostPower.refusedOn = null
  })
  it('Bluetooth and Muon3D share an address but not a refusal', () => {
    const bluetooth = hostConnectionKey('https://muon-cloud.invalid', 'p1', 'Via Bluetooth')
    const muon3d = hostConnectionKey('https://muon-cloud.invalid', 'p1', 'Through Muon3D')
    expect(bluetooth).not.toBe(muon3d)
    markHostRefused(bluetooth)
    expect(hostPower.refusedOn === muon3d).toBe(false)
    syncHostRefusal(bluetooth)
    expect(hostPower.refusedOn).toBe(bluetooth)
    // The route changes: what the old one refused is forgotten, and does not come back with it.
    syncHostRefusal(muon3d)
    expect(hostPower.refusedOn).toBeNull()
    syncHostRefusal(bluetooth)
    expect(hostPower.refusedOn).toBeNull()
  })
})
