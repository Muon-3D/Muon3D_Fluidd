import { describe, expect, it } from 'vitest'
import { ANDROID_STORE_URL, appLinkFor, LIBRARY_URL, MUON_APP_URL, SLICER_URL, SUITE_PRODUCTS } from '../products'

describe('suite products', () => {
  it('four products in order', () => {
    expect(SUITE_PRODUCTS.map(product => product.id)).toEqual(['control', 'slicer', 'library', 'app'])
  })

  it('slicer is external to the hosted slicer', () => {
    expect(SLICER_URL).toBe('https://slicer.muon3d.com/')
    expect(SUITE_PRODUCTS.find(product => product.id === 'slicer')).toMatchObject({
      kind: 'external',
      href: SLICER_URL
    })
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
