import { afterEach, describe, expect, it, vi } from 'vitest'
import { designLink, designTabEnabled } from '../design-link'

afterEach(() => { vi.unstubAllEnvs() })

describe('the Design tab (KAN-13416)', () => {
  it('is off unless the build says exactly "true"', () => {
    expect(designTabEnabled()).toBe(false)
    for (const value of ['', 'false', '1', 'TRUE']) {
      vi.stubEnv('VITE_CONTROL_DESIGN_TAB', value)
      expect(designTabEnabled()).toBe(false)
    }
    vi.stubEnv('VITE_CONTROL_DESIGN_TAB', 'true')
    expect(designTabEnabled()).toBe(true)
  })

  it('tells Design the name, the bed and the nozzle, after the #, so no server gets them', () => {
    const url = new URL(designLink({ name: 'Maple & Co', bed: { minX: -5, minY: 0, maxX: 220, maxY: 210 }, nozzle: 0.4 }))
    expect([url.origin, url.pathname, url.search]).toEqual(['https://design.muon3d.com', '/', ''])
    expect(Object.fromEntries(new URLSearchParams(url.hash.slice(1)))).toEqual({ printer: 'Maple & Co', bed: '225x210', nozzle: '0.4' })
  })

  it('leaves out what is not known, and a name that is an address', () => {
    expect(designLink({ name: '' })).toBe('https://design.muon3d.com/')
    for (const name of ['192.168.1.5', '192.168.1.5:7125', 'muon-maple-e5ca.local', '[fe80::1]', 'abc.muonlan.net']) expect(designLink({ name })).toBe('https://design.muon3d.com/')
    expect(designLink({ name: 'Maple', bed: { minX: 0, minY: 0, maxX: 0, maxY: 0 }, nozzle: NaN })).toBe('https://design.muon3d.com/#printer=Maple')
  })
})
