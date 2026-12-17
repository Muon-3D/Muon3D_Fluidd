import { describe, expect, it, vi } from 'vitest'
import { ANDROID_STORE_URL, appLinkFor, LIBRARY_URL, MUON_APP_URL, SUITE_PRODUCTS, suiteProducts } from '../products'

describe('suite products', () => {
  it('five products in order', () => {
    expect(SUITE_PRODUCTS.map(product => product.id)).toEqual(['control', 'slicer', 'library', 'store', 'app'])
  })

  it('limits staff destinations by role and site availability', () => {
    expect(suiteProducts(null)).toEqual(SUITE_PRODUCTS)
    expect(suiteProducts('moderator').slice(5).map(p => p.id)).toEqual(['admin'])
    expect(suiteProducts('admin').slice(5).map(p => p.href)).toEqual(['/admin', 'https://fleet.muon3d.com'])
    vi.stubEnv('VITE_CONTROL_OBSERVABILITY_LINK', 'true')
    vi.stubEnv('VITE_CONTROL_ADMIN_SITE_LINK', 'true')
    try {
      expect(suiteProducts('admin').slice(5).map(p => p.href)).toEqual(['https://admin.muon3d.com', 'https://fleet.muon3d.com', 'https://observe.muon3d.com'])
      expect(suiteProducts('moderator').slice(5).map(p => p.id)).toEqual(['admin'])
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('library is external', () => {
    expect(LIBRARY_URL).toBe('https://library.muon3d.com')
    expect(SUITE_PRODUCTS.find(product => product.id === 'library')).toMatchObject({
      kind: 'external',
      href: LIBRARY_URL
    })
  })

  it('appLinkFor picks the Play listing on Android', () => {
    expect(appLinkFor('Mozilla/5.0 (Linux; Android 14)')).toBe(ANDROID_STORE_URL)
    expect(appLinkFor('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)')).toBe(MUON_APP_URL)
    expect(appLinkFor('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe(MUON_APP_URL)
  })
})
