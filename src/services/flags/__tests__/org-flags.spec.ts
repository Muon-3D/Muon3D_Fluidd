import { afterEach, describe, expect, it, vi } from 'vitest'
import { fleetOwnerEnabled, orgConsoleEnabled } from '..'

const CONTROL = new URL('https://control.muon3d.com')
const PRINTER = new URL('https://abcdefghijklmnopqrst.muonlan.net')
const E2E = new URL('http://localhost:8098')

afterEach(() => { vi.unstubAllEnvs() })

describe.each([
  ['VITE_CONTROL_ORG', orgConsoleEnabled],
  ['VITE_CONTROL_FLEET_OWNER', fleetOwnerEnabled]
] as const)('%s', (flag, enabled) => {
  it('is off by default (no env var, no config)', () => {
    vi.stubEnv(flag, undefined as unknown as string)
    vi.stubEnv('VITE_CONTROL_ACCOUNTS_E2E_ORIGIN', undefined as unknown as string)
    expect(enabled(CONTROL)).toBe(false)
    expect(enabled(E2E)).toBe(false)
  })

  it("flag 'true' on cloud origin is on", () => {
    vi.stubEnv(flag, 'true')
    expect(enabled(CONTROL)).toBe(true)
    expect(enabled(new URL('https://app.muon3d.com'))).toBe(false)
    expect(enabled(new URL('http://10.42.0.1'))).toBe(false)
  })

  it("'false' or '1' is off", () => {
    for (const value of ['false', '1', 'TRUE', '']) {
      vi.stubEnv(flag, value)
      expect(enabled(CONTROL)).toBe(false)
    }
  })

  it('printer secure origin is off', () => {
    vi.stubEnv(flag, 'true')
    vi.stubEnv('VITE_CONTROL_ACCOUNTS_E2E_ORIGIN', PRINTER.origin)
    expect(enabled(PRINTER)).toBe(false)
  })

  it('the origin in VITE_CONTROL_ACCOUNTS_E2E_ORIGIN is honoured (vi.stubEnv)', () => {
    vi.stubEnv(flag, 'true')
    vi.stubEnv('VITE_CONTROL_ACCOUNTS_E2E_ORIGIN', E2E.origin)
    expect(enabled(E2E)).toBe(true)
    expect(enabled(new URL('http://localhost:8097'))).toBe(false)
  })
})
