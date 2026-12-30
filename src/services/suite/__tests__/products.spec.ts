import { describe, expect, it } from 'vitest'
import { ANDROID_STORE_URL, appLinkFor, CONTROL_ROUTES, LIBRARY_URL } from '../products'
import { productsFor, staffProducts } from '../header'
import list from '../muon-products.json'

describe('suite products', () => {
  it('everybody gets the live products in the shared order, the Store among them', () => {
    expect(productsFor().map(p => p.id)).toEqual(['control', 'discover', 'design', 'slicer', 'app', 'store'])
    expect(productsFor().find(p => p.id === 'store')).toMatchObject({ name: 'Store', address: 'https://muon3d.com/' })
  })

  it('only Control stays local, the others open their own sites', () => {
    expect(CONTROL_ROUTES).toEqual({ control: '/' })
    expect(productsFor().find(p => p.id === 'slicer')?.address).toBe('https://slicer.muon3d.com/')
  })

  it('staff products by access, and nothing that has no address yet', () => {
    const suiteStaffProducts = (role: string | null) => productsFor(staffProducts(undefined, role)).filter(p => !productsFor().includes(p))
    expect(suiteStaffProducts(null)).toEqual([])
    expect(suiteStaffProducts('moderator').map(p => p.id)).toEqual(['admin'])
    expect(suiteStaffProducts('admin').map(p => p.id)).toEqual(['fleet', 'admin', 'observability'])
    const offered = [...productsFor(), ...suiteStaffProducts('admin')].map(p => p.id)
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
