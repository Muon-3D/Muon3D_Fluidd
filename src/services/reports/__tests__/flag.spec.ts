import { afterEach, describe, expect, it, vi } from 'vitest'
import { cloudFeatureEnabled } from '@/services/flags'

const at = (origin: string) => {
  const u = new URL(origin)
  return { origin: u.origin, protocol: u.protocol, hostname: u.hostname }
}

afterEach(() => { vi.unstubAllEnvs() })

describe('VITE_CONTROL_REPORTS', () => {
  it('is off unless the build value is exactly "true"', () => {
    for (const value of ['', 'false', '1', 'TRUE']) {
      vi.stubEnv('VITE_CONTROL_REPORTS', value)
      expect(cloudFeatureEnabled('VITE_CONTROL_REPORTS', at('https://control.muon3d.com'))).toBe(false)
    }
  })

  it('works on control.muon3d.com and on no printer-served origin', () => {
    vi.stubEnv('VITE_CONTROL_REPORTS', 'true')
    expect(cloudFeatureEnabled('VITE_CONTROL_REPORTS', at('https://control.muon3d.com'))).toBe(true)
    // So the /settings/privacy route is not registered there and a visit falls to the 404 page.
    expect(cloudFeatureEnabled('VITE_CONTROL_REPORTS', at('https://abcdefghijklmnopqrst.muonlan.net'))).toBe(false)
    expect(cloudFeatureEnabled('VITE_CONTROL_REPORTS', at('http://192.168.1.37'))).toBe(false)
  })
})
