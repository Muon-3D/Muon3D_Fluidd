import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import PrivacySettings from '../PrivacySettings.vue'

vi.mock('@/services/reports/privacy', () => ({
  autoReportsDefault: () => false,
  setAutoReports: vi.fn(),
  storedAutoReports: () => null
}))

describe('Settings > Privacy copy', () => {
  const text = mount(PrivacySettings).text().replace(/\s+/g, ' ')

  it('names everything an automatic report carries: version, browser, OS and channel', () => {
    expect(text).toContain('the Control version, your browser and operating system, and whether this is the stable or beta channel')
    expect(text).toContain('Control version, browser, operating system and release channel')
  })

  it('claims only what the console does: the IP address is not stored with the report', () => {
    expect(text).toContain('Your IP address is not stored with the report')
    expect(text).not.toContain('the server does not store it')
  })

  it('points only at entry points that exist', () => {
    expect(text).toContain('From the recovery banner, or here.')
    expect(text).not.toMatch(/error card|Help ›/)
  })
})
