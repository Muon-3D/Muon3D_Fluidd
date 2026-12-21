import { describe, expect, it } from 'vitest'
import { ANDROID_STORE_URL, appLinkFor, LIBRARY_URL, MUON_APP_URL, STORE_URL, suiteProducts } from '../products'

describe('suite products', () => {
  it('public products in order', () => {
    expect(suiteProducts(null, '').map(product => product.id)).toEqual(['control', 'slicer', 'design', 'library', 'app'])
  })

  it('hides Store until a storefront is configured', () => {
    expect(STORE_URL).toBe('')
    expect(suiteProducts('admin', '').some(p => p.id === 'store')).toBe(false)
    const url = 'https://store.example.test'
    expect(suiteProducts(null, '', url).find(p => p.id === 'store')).toMatchObject({ name: 'Store', kind: 'external', href: url })
  })

  it('library is external', () => {
    expect(LIBRARY_URL).toBe('https://library.muon3d.com')
    expect(suiteProducts(null, '').find(product => product.id === 'library')).toMatchObject({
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
