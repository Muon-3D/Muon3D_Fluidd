import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { autoReportsDefault, autoReportsOn, AUTO_REPORTS_KEY } from '../privacy'
import { controlChannel, reportChannel, setPrinterReportContext, type ReportContext } from '../env'

vi.mock('@/services/account/client', () => ({ accountRequest: vi.fn(() => Promise.resolve({})) }))

const channels = ['stable', 'beta', 'test', 'dev', undefined] as const

describe('automatic reports default', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => {
    vi.unstubAllEnvs()
    setPrinterReportContext(() => null)
  })

  for (const channel of channels) {
    for (const admin of [false, true, undefined]) {
      const expected = channel === 'beta' || channel === 'test' || channel === 'dev' || admin === true
      it(`pure: ${channel ?? 'unknown'} channel, admin ${admin ?? 'unknown'}`, () => {
        expect(autoReportsDefault({ channel, admin })).toBe(expected)
      })
      for (const stored of ['on', 'off', null] as const) {
        it(`printer ${channel ?? 'unknown'}, admin ${admin ?? 'unknown'}, stored ${stored ?? 'nothing'}`, () => {
          setPrinterReportContext((): ReportContext => ({ channel, admin }))
          if (stored) localStorage.setItem(AUTO_REPORTS_KEY, stored)
          expect(autoReportsOn()).toBe(stored ? stored === 'on' : expected)
        })
      }
    }
  }

  it('no printer and no override is stable and off', () => {
    expect(autoReportsDefault()).toBe(false)
    expect(autoReportsOn()).toBe(false)
  })

  it('the env override applies only while the printer is unknown', () => {
    vi.stubEnv('VITE_CONTROL_CHANNEL', 'beta')
    expect(autoReportsOn()).toBe(true)
    setPrinterReportContext(() => ({ channel: 'stable', admin: false }))
    expect(autoReportsOn()).toBe(false)
    setPrinterReportContext(() => null)
    vi.stubEnv('VITE_CONTROL_CHANNEL', '')
    vi.stubEnv('VITE_CONTROL_ADMIN_BUILD', 'true')
    expect(autoReportsOn()).toBe(true)
  })

  it('sends stable or beta only: test and dev go as beta', () => {
    setPrinterReportContext(() => ({ channel: 'test' }))
    expect(controlChannel()).toBe('beta')
    setPrinterReportContext(() => ({ channel: 'dev' }))
    expect(reportChannel()).toBe('dev')
    expect(controlChannel()).toBe('beta')
    setPrinterReportContext(() => ({ channel: 'beta' }))
    expect(controlChannel()).toBe('beta')
    setPrinterReportContext(() => null)
    expect(controlChannel()).toBe('stable')
  })

  it('a failed storage read means the default', () => {
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied') })
    expect(autoReportsOn()).toBe(false)
    get.mockRestore()
  })
})
