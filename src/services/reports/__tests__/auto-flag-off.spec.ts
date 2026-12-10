import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { crashPrompt, reportAuto, resetAuto } from '../auto'
import { faultFromCrash } from '../prefault'
import { AUTO_REPORTS_KEY } from '../privacy'

vi.mock('@/services/flags', () => ({ cloudFeatureEnabled: () => false }))
vi.mock('../prefault', () => ({ faultFromCrash: vi.fn() }))
vi.mock('@/services/account/client', () => ({ accountRequest: vi.fn(() => Promise.resolve({})) }))

describe('flag off (VITE_CONTROL_REPORTS)', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    resetAuto()
    localStorage.clear()
    fetchMock = vi.fn<unknown[], unknown>(() => Promise.resolve(new Response(null, { status: 202 })))
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => { vi.unstubAllGlobals() })

  it('reportAuto returns false and sends nothing, even with the switch stored on', () => {
    localStorage.setItem(AUTO_REPORTS_KEY, 'on')
    expect(reportAuto('App', new Error('boom'))).toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(crashPrompt.queue).toHaveLength(0)
    expect(faultFromCrash).not.toHaveBeenCalled()
  })
})
