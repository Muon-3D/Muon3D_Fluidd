import { describe, expect, it } from 'vitest'
import { getters } from '../getters'
import { UNNAMED_PRINTER } from '@/services/muon-cloud/unnamed-printer'

const shown = (instanceName: string, hostname?: string) => (getters.getDisplayName as any)(
  { uiSettings: { general: { instanceName } } }, {}, { printer: { printer: { info: hostname ? { hostname } : {} } } })

describe('the name in the header and the tab, before the printer\'s own is known (KAN-2286)', () => {
  it('never shows the stand-in "the printer" as if it were the name', () => {
    expect(shown(UNNAMED_PRINTER, 'muon-hazel-41c2')).toBe('muon-hazel-41c2')
    expect(shown(UNNAMED_PRINTER)).not.toBe(UNNAMED_PRINTER)
  })

  it('shows a real name as it is', () => {
    expect(shown('Hazel', 'muon-hazel-41c2')).toBe('Hazel')
  })
})
