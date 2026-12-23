import { afterEach, describe, expect, it, vi } from 'vitest'
import { ANDROID_STORE_URL, appLinkFor, LIBRARY_URL, MUON_APP_URL, STORE_URL, suiteExtras, suiteProducts } from '../products'

afterEach(() => { vi.unstubAllEnvs() })

describe('suite products', () => {
  it('the shared five, in Fleet\'s order, by access', () => {
    expect(suiteProducts(null).map(p => p.id)).toEqual(['control', 'library'])
    expect(suiteProducts('moderator').map(p => p.id)).toEqual(['control', 'library', 'admin'])
    expect(suiteProducts('admin').map(p => p.id)).toEqual(['control', 'library', 'admin', 'fleet', 'observability'])
  })

  it('Observability is Coming soon until its site exists', () => {
    expect(suiteProducts('admin').find(p => p.id === 'observability')).toMatchObject({ kind: 'soon', href: '', description: 'Coming soon' })
    vi.stubEnv('VITE_CONTROL_OBSERVABILITY_LINK', 'true')
    expect(suiteProducts('admin').find(p => p.id === 'observability')).toMatchObject({ kind: 'external', href: 'https://observe.muon3d.com' })
  })

  it('offers the Store, which is the website until the shop is public', () => {
    expect(STORE_URL).toBe('https://muon3d.com')
    expect(suiteExtras('').map(p => p.id)).toEqual(['slicer', 'app', 'store'])
    expect(suiteExtras('').find(p => p.id === 'store')).toMatchObject({ name: 'Store', kind: 'external', href: STORE_URL })
  })

  it('library is external', () => {
    expect(LIBRARY_URL).toBe('https://library.muon3d.com')
    expect(suiteProducts(null).find(product => product.id === 'library')).toMatchObject({ kind: 'external', href: LIBRARY_URL })
  })

  it('appLinkFor picks the Play listing on Android', () => {
    expect(appLinkFor('Mozilla/5.0 (Linux; Android 14)')).toBe(ANDROID_STORE_URL)
    expect(appLinkFor('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)')).toBe(MUON_APP_URL)
    expect(appLinkFor('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe(MUON_APP_URL)
  })
})
