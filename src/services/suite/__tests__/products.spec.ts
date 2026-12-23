import { describe, expect, it } from 'vitest'
import { ANDROID_STORE_URL, appLinkFor, LIBRARY_URL, suiteProducts, suiteStaffProducts } from '../products'
import list from '../muon-products.json'

describe('suite products', () => {
  it('everybody gets the live products in the shared order, the Store among them', () => {
    expect(suiteProducts('').map(p => p.id)).toEqual(['control', 'library', 'slicer', 'design', 'store'])
    expect(suiteProducts('').find(p => p.id === 'store')).toMatchObject({ name: 'Store', kind: 'external', href: 'https://muon3d.com/' })
  })

  it('Control and Slicer are pages of Control, the others open their own sites', () => {
    expect(suiteProducts('').filter(p => p.kind === 'route').map(p => p.href)).toEqual(['/', '/slice'])
  })

  it('staff products by access, and nothing that has no address yet', () => {
    expect(suiteStaffProducts(null)).toEqual([])
    expect(suiteStaffProducts('moderator').map(p => p.id)).toEqual(['admin'])
    expect(suiteStaffProducts('admin').map(p => p.id)).toEqual(['admin', 'fleet'])
    const offered = [...suiteProducts(''), ...suiteStaffProducts('admin')].map(p => p.id)
    for (const p of list.products.filter(p => p.address === null)) expect(offered).not.toContain(p.id)
  })

  it('the Library address the rest of Control links to has no last slash', () => {
    expect(LIBRARY_URL).toBe('https://library.muon3d.com')
  })

  it('appLinkFor picks the Play listing on Android', () => {
    expect(appLinkFor('Mozilla/5.0 (Linux; Android 14)', 'https://muon3d.com/app')).toBe(ANDROID_STORE_URL)
    expect(appLinkFor('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', 'https://muon3d.com/app')).toBe('https://muon3d.com/app')
  })
})
