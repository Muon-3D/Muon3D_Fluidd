import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cloudFeatureEnabled, controlHomeV3, firstPaintEnabled, helpEnabled, yearSpoolEnabled } from '..'

const hostConfigState = {
  hosted: false,
  blacklist: ['fluidd.xyz', 'fluidd.net', 'app.muon3d.com', 'control.muon3d.com'] as string[],
  endpoints: [] as string[],
  themePresets: []
}

const CONTROL = 'https://control.muon3d.com'
const PRINTER_SECURE = 'https://abcdefghijklmnopqrst.muonlan.net'
const PRINTER_LAN = 'http://192.168.1.37'
const E2E_ORIGIN = 'http://localhost:8090'

function at (origin: string) {
  const u = new URL(origin)
  return { origin: u.origin, protocol: u.protocol, host: u.host, hostname: u.hostname }
}

beforeEach(() => {
  hostConfigState.hosted = false
  hostConfigState.blacklist = ['fluidd.xyz', 'fluidd.net', 'app.muon3d.com', 'control.muon3d.com']
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('the year and spool flag', () => {
  it('is off by default', () => {
    expect(yearSpoolEnabled()).toBe(false)
  })

  it.each(['', 'false', '1', 'yes', 'TRUE', ' true'])('is off for %j: only "true" turns it on', (value) => {
    vi.stubEnv('VITE_CONTROL_YEAR_SPOOL', value)
    expect(yearSpoolEnabled()).toBe(false)
  })

  it('is on for "true", from the build', () => {
    vi.stubEnv('VITE_CONTROL_YEAR_SPOOL', 'true')
    expect(yearSpoolEnabled()).toBe(true)
  })
})

describe('the first paint flag', () => {
  it('is off by default', () => {
    expect(firstPaintEnabled()).toBe(false)
  })

  it.each(['', 'false', '1', 'yes', 'TRUE', ' true'])('is off for %j: only "true" turns it on', (value) => {
    vi.stubEnv('VITE_CONTROL_FIRST_PAINT', value)
    expect(firstPaintEnabled()).toBe(false)
  })

  it('is on for "true", from the build', () => {
    vi.stubEnv('VITE_CONTROL_FIRST_PAINT', 'true')
    expect(firstPaintEnabled()).toBe(true)
  })

  it('is separate from the year flag', () => {
    vi.stubEnv('VITE_CONTROL_YEAR_SPOOL', 'true')
    expect(firstPaintEnabled()).toBe(false)
  })
})

describe('controlHomeV3', () => {
  it('controlHomeV3 is false on a printer-served origin', () => {
    // Plain-HTTP printer on LAN (not blacklisted, hosted: false).
    expect(controlHomeV3(hostConfigState, at(PRINTER_LAN))).toBe(false)

    // E2E printerHosted: true removes localhost from blacklist with hosted: false.
    hostConfigState.blacklist = ['fluidd.xyz', 'fluidd.net', 'app.muon3d.com', 'control.muon3d.com', '127.0.0.1']
    vi.stubEnv('VITE_CONTROL_ACCOUNTS_E2E_ORIGIN', E2E_ORIGIN)
    expect(controlHomeV3(hostConfigState, at(E2E_ORIGIN))).toBe(false)

    // Printer secure origin (<label>.muonlan.net over HTTPS), even if hosted were true.
    hostConfigState.hosted = true
    expect(controlHomeV3(hostConfigState, at(PRINTER_SECURE))).toBe(false)
    expect(controlHomeV3(hostConfigState, at('https://192-168-1-37.abcdefghijklmnopqrst.muonlan.net'))).toBe(false)
  })

  it('controlHomeV3 is true on the cloud origin', () => {
    expect(controlHomeV3(hostConfigState, at(CONTROL))).toBe(true)

    hostConfigState.hosted = true
    hostConfigState.blacklist = []
    expect(controlHomeV3(hostConfigState, at(CONTROL))).toBe(true)
  })
})

describe('cloudFeatureEnabled', () => {
  it('cloudFeatureEnabled needs the exact string true', () => {
    for (const value of [undefined, '', '1', 'TRUE', 'True', 'yes', ' true']) {
      vi.stubEnv('VITE_X', value as string)
      expect(cloudFeatureEnabled('VITE_X', at(CONTROL))).toBe(false)
    }

    vi.stubEnv('VITE_X', 'true')
    expect(cloudFeatureEnabled('VITE_X', at(CONTROL))).toBe(true)
    expect(cloudFeatureEnabled('VITE_X', at('https://app.muon3d.com'))).toBe(false)
    expect(cloudFeatureEnabled('VITE_X', at('http://control.muon3d.com'))).toBe(false)
    expect(cloudFeatureEnabled('VITE_X', at(PRINTER_LAN))).toBe(false)
  })

  it('cloudFeatureEnabled is false on a printer secure origin', () => {
    vi.stubEnv('VITE_X', 'true')
    expect(cloudFeatureEnabled('VITE_X', at(PRINTER_SECURE))).toBe(false)
    expect(cloudFeatureEnabled('VITE_X', at('https://192-168-1-37.abcdefghijklmnopqrst.muonlan.net'))).toBe(false)

    // Even if an e2e env var ever named a printer secure origin, it stays false.
    vi.stubEnv('VITE_CONTROL_ACCOUNTS_E2E_ORIGIN', PRINTER_SECURE)
    expect(cloudFeatureEnabled('VITE_X', at(PRINTER_SECURE))).toBe(false)
  })

  it('controlHomeV3 and cloudFeatureEnabled resolve for the e2e origin', () => {
    hostConfigState.blacklist = ['fluidd.xyz', 'fluidd.net', 'app.muon3d.com', 'control.muon3d.com', 'localhost', '127.0.0.1']
    vi.stubEnv('VITE_X', 'true')
    expect(cloudFeatureEnabled('VITE_X', at(E2E_ORIGIN))).toBe(false)

    vi.stubEnv('VITE_CONTROL_ACCOUNTS_E2E_ORIGIN', E2E_ORIGIN)
    expect(controlHomeV3(hostConfigState, at(E2E_ORIGIN))).toBe(true)
    expect(cloudFeatureEnabled('VITE_X', at(E2E_ORIGIN))).toBe(true)
    expect(cloudFeatureEnabled('VITE_X', at('http://localhost:8091'))).toBe(false)
  })
})

describe('helpEnabled', () => {
  it('helpEnabled needs exact true, cloud origin and not printer origin', () => {
    vi.stubGlobal('location', at(CONTROL))
    expect(helpEnabled()).toBe(false)

    for (const value of ['', 'false', '1', 'TRUE', ' true']) {
      vi.stubEnv('VITE_CONTROL_HELP', value)
      expect(helpEnabled()).toBe(false)
    }

    vi.stubEnv('VITE_CONTROL_HELP', 'true')
    expect(helpEnabled()).toBe(true)

    vi.stubGlobal('location', at(E2E_ORIGIN))
    expect(helpEnabled()).toBe(false)

    vi.stubEnv('VITE_CONTROL_ACCOUNTS_E2E_ORIGIN', E2E_ORIGIN)
    expect(helpEnabled()).toBe(true)

    vi.stubGlobal('location', at(PRINTER_LAN))
    expect(helpEnabled()).toBe(false)

    vi.stubEnv('VITE_CONTROL_ACCOUNTS_E2E_ORIGIN', PRINTER_SECURE)
    vi.stubGlobal('location', at(PRINTER_SECURE))
    expect(helpEnabled()).toBe(false)
  })

  it('helpEnabled accepts the Control E2E origin alone', () => {
    vi.stubEnv('VITE_CONTROL_ACCOUNTS_E2E_ORIGIN', '')
    vi.stubEnv('VITE_CONTROL_E2E_ORIGIN', E2E_ORIGIN)
    vi.stubGlobal('location', at(E2E_ORIGIN))

    vi.stubEnv('VITE_CONTROL_HELP', 'TRUE')
    expect(helpEnabled()).toBe(false)
    vi.stubEnv('VITE_CONTROL_HELP', 'true')
    expect(helpEnabled()).toBe(true)

    vi.stubGlobal('location', at('http://localhost:8091'))
    expect(helpEnabled()).toBe(false)

    vi.stubEnv('VITE_CONTROL_E2E_ORIGIN', PRINTER_SECURE)
    vi.stubGlobal('location', at(PRINTER_SECURE))
    expect(helpEnabled()).toBe(false)
  })
})
