import { describe, it, expect } from 'vitest'
import {
  RESTART_ROWS, askOnSystemPage, atPrinterLine, openPrinterKey, hostConnectionKey, syncHostRefusal, canStopService, clearHostOff, hostPower, isRefusal, markHostOff, markHostRefused, needsCooling, printStopWarning, restartLayout, runningLine, serviceLog, shutdownHeatLine, takeAsked, took, yesInTime, ANSWER_TOO_LATE, UNKNOWN_PRINT_WARNING, YES_LASTS_MS, YES_WAITS_MS, hotRestartLine, hotShutdownLine, notSaid, samePrint, type GoingOn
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
    expect(hotRestartLine(210, 'Klipper')).toBe('The nozzle is still at 210 °C. Its cooling fan can stop while Klipper restarts.')
    expect(hotRestartLine(35, 'the printer', 200)).toBe('The nozzle is heating to 200 °C. Its cooling fan can stop while the printer restarts.')
    expect(hotRestartLine(35, 'the printer', 40)).toBe('')
    expect(hotRestartLine(60, 'the printer', 200)).toMatch(/^The nozzle is still at 60 °C/)
    expect(hotShutdownLine(35, 200)).toBe('The nozzle is heating to 200 °C. Its cooling fan can stop when the printer shuts down.')
    expect(hotShutdownLine(209.6)).toBe('The nozzle is still at 210 °C. Its cooling fan can stop when the printer shuts down.')
    expect(hotShutdownLine(49.9)).toBe('')
    expect(hotShutdownLine(null)).toBe('')
  })

  it('KAN-15200: tells a print from the same file started again by how long it has run', () => {
    const then = { file: 'a.gcode', ran: 600, at: 1000 }
    const later = (ran: number | null, s: number, file = 'a.gcode') => ({ file, ran, at: 1000 + s * 1000 })
    expect(samePrint(then, later(640, 40))).toBe(true)
    // What is held may be a little old.
    expect(samePrint(then, later(600, 50))).toBe(true)
    expect(samePrint(then, later(590, 5))).toBe(false)
    expect(samePrint(then, later(650, 700))).toBe(false)
    expect(samePrint(then, later(640, 40, 'b.gcode'))).toBe(false)
    expect(samePrint(then, later(null, 40))).toBe(true)
  })

  describe('KAN-15200: what is true at the yes and the question did not say', () => {
    const REST: GoingOn = { print: false, printUnknown: false, mark: { file: null, ran: null, at: 0 }, busy: false, hot: false, heating: false, heatUnknown: false }
    const is = (more: Partial<GoingOn>): GoingOn => ({ ...REST, ...more })
    const A = is({ print: true, busy: true, hot: true, heating: true, mark: { file: 'a.gcode', ran: null, at: 0 } })
    const B = { ...A, mark: { ...A.mark, file: 'b.gcode' } }

    it.each([
      ['nothing has changed', REST, REST, null],
      ['it became busy', REST, is({ busy: true }), 'started'],
      ['the nozzle became hot', REST, is({ hot: true }), 'started'],
      ['a heater was set', is({ busy: true, hot: true }), is({ busy: true, hot: true, heating: true }), 'started'],
      ['a print started', is({ busy: true, hot: true, heating: true }), A, 'started'],
      ['it came to rest', is({ busy: true, hot: true, heating: true }), REST, null],
      ['the heat was not seen, and was said so', is({ heatUnknown: true }), is({ hot: true, heating: true }), null],
      ['the heat was not seen, and it became busy', is({ heatUnknown: true }), is({ busy: true }), 'started'],
      ['the print goes on', A, A, null],
      ['the print ended, still hot and moving', A, { ...A, print: false }, null],
      ['another print is on', A, B, 'otherPrint'],
      ['the print can no longer be told', A, is({ printUnknown: true }), 'unseen'],
      ['rest can no longer be told', REST, is({ printUnknown: true }), 'unseen'],
      ['a possible print was one', is({ printUnknown: true, heatUnknown: true }), A, null],
      ['a possible print was another file than the one held', is({ printUnknown: true, mark: B.mark }), A, 'otherPrint'],
      ['it still can not be told', is({ printUnknown: true }), is({ printUnknown: true }), null]
    ] as const)('%s', (_, said, now, why) => {
      expect(notSaid(said, now)).toBe(why)
    })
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
    const walnut = (slug: string) => slug === 'walnut'
    askOnSystemPage('computer', 'walnut', 1000)
    expect(takeAsked(walnut, 2000)).toBe('computer')
    expect(takeAsked(walnut, 2000)).toBeNull()
    askOnSystemPage('shutdown', 'walnut', 1000)
    expect(takeAsked(walnut, 12_000)).toBe('late')
    expect(takeAsked(walnut, 1001)).toBeNull()
    // Meant for one printer: with another one open it is dropped, not kept for later.
    askOnSystemPage('shutdown', 'boxwood', 1000)
    expect(takeAsked(walnut, 1001)).toBe('another')
    expect(takeAsked(slug => slug === 'boxwood', 1002)).toBeNull()
    askOnSystemPage('shutdown', null, 1000)
    expect(takeAsked(() => true, 1001)).toBe('another')
  })
})

describe('a restart the printer refuses over this connection (KAN-13070)', () => {
  it('says where it can be done, in the words the page agreed', () => {
    expect(atPrinterLine('managed')).toBe('At the printer or on its Wi-Fi')
    // Over WebTransport the person is on that Wi-Fi already: what works is the printer or its own address.
    expect(atPrinterLine('wt')).toBe('At the printer, or open Muon3D Print at its own address')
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

describe('a restart asked for before the printer has a name (KAN-15204)', () => {
  const none = () => true
  const AT = 'http://192.168.1.20'
  const AWAY = 'https://muon-cloud.invalid'
  const NEAR = 'https://muon-wt.invalid'

  it('is taken up by the page of the same connection, once', () => {
    askOnSystemPage('klipper', null, 1000, openPrinterKey(AT, null, null))
    expect(takeAsked(none, 1001, openPrinterKey(AT, null, null))).toBe('klipper')
    expect(takeAsked(none, 1002, AT)).toBeNull()
  })

  it.each([
    ['another address', AT, 'http://192.168.1.21'],
    ['another printer through Muon3D', `${AWAY}|hazel`, `${AWAY}|oak`],
    ['a page that knows no printer', AT, null]
  ])('is not taken up for %s', (_, asked, open) => {
    askOnSystemPage('klipper', null, 1000, asked)
    expect(takeAsked(none, 1001, open)).toBe('another')
  })

  it('is not taken up by another printer that has taken the same address meanwhile', () => {
    askOnSystemPage('klipper', null, 1000, openPrinterKey(AT, null, null, 'hazel'))
    expect(takeAsked(none, 1001, openPrinterKey(AT, null, null, 'oak'))).toBe('another')
    askOnSystemPage('klipper', null, 1000, openPrinterKey(AT, null, null, 'hazel'))
    expect(takeAsked(none, 1001, openPrinterKey(AT, null, null))).toBe('another')
  })

  it('is taken up where the id was not known yet when it was asked for, and has been learned since', () => {
    askOnSystemPage('boards', null, 1000, openPrinterKey(AT, null, null))
    expect(takeAsked(none, 1001, openPrinterKey(AT, null, null, 'hazel'))).toBe('boards')
  })

  it('knows the open printer by its address, or by its id behind a placeholder', () => {
    expect(openPrinterKey(AT, null, null)).toBe(AT)
    expect(openPrinterKey(AT, null, null, 'hazel')).toBe(`${AT}|hazel`)
    expect(openPrinterKey(AWAY, 'hazel', 'oak')).toBe(`${AWAY}|hazel`)
    expect(openPrinterKey(NEAR, 'hazel', 'oak')).toBe(`${NEAR}|oak`)
  })

  it.each([['', 'hazel', 'oak'], [undefined, 'hazel', 'oak'], [AWAY, null, 'oak'], [NEAR, 'hazel', undefined]] as const)('is not certain of the printer at %s (%#)', (apiUrl, cloudId, wtId) => {
    expect(openPrinterKey(apiUrl, cloudId, wtId)).toBeNull()
  })
})
