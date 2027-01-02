import { describe, expect, it } from 'vitest'
import { LEGAL_DOC_IDS, isLegalDocId } from '../content'
import router from '../../../router'

describe('the legal route', () => {
  it('is the legal page, not Page not found', () => {
    const route = (router.options.routes ?? []).find(r => r.name === 'LegalPage')!
    expect(route.path).toBe('/legal/:doc')
    expect('component' in route && typeof route.component).toBe('function')
  })

  it('knows the six documents and nothing else', () => {
    expect(LEGAL_DOC_IDS).toEqual(['privacy', 'terms', 'cookies', 'printer-data', 'library', 'beta-terms'])
    expect(isLegalDocId('privacy')).toBe(true)
    expect(isLegalDocId('imprint')).toBe(false)
  })
})
