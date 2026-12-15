import { adminSiteLink, FLEET_URL, observabilityUrl, staffMenuItems, type StaffRole } from '@/services/admin/membership'
import { ADMIN_URL } from '@/services/account/links'

export type SuiteProductId = 'control' | 'slicer' | 'library' | 'app' | 'store' | 'admin' | 'fleet' | 'observability'

export const SLICER_URL = 'https://slicer.muon3d.com'

export interface SuiteProduct {
  id: SuiteProductId
  name: string
  description: string
  icon: string
  kind: 'current' | 'route' | 'external' | 'app'
  href: string
}

export const LIBRARY_URL = 'https://library.muon3d.com'
export const MUON_APP_URL = 'https://muon3d.com/app'
export const ANDROID_STORE_URL = 'https://play.google.com/store/apps/details?id=com.muon3d.app'

export const SUITE_PRODUCTS: readonly SuiteProduct[] = [
  { id: 'control', name: 'Control', description: 'Your printers, files and sharing', icon: 'printer', kind: 'current', href: '/' },
  { id: 'slicer', name: 'Slicer', description: 'Prepare a model for the M1', icon: 'slicer', kind: 'external', href: SLICER_URL },
  { id: 'library', name: 'Library', description: 'Models to browse, save and print', icon: 'library', kind: 'external', href: LIBRARY_URL },
  { id: 'store', name: 'Store', description: 'Printers and accessories', icon: 'card', kind: 'external', href: 'https://muon3d.com' },
  { id: 'app', name: 'Muon app', description: 'Your printers on iPhone and Android', icon: 'phone', kind: 'app', href: MUON_APP_URL }
]

export function suiteProducts (role: StaffRole | null): SuiteProduct[] {
  const products = [...SUITE_PRODUCTS]
  const allowed = staffMenuItems(role)
  const external = adminSiteLink()
  if (allowed.includes('admin')) products.push({ id: 'admin', name: 'Admin', description: 'Manage accounts', icon: 'shield', kind: external ? 'external' : 'route', href: external ? ADMIN_URL : '/admin' })
  if (allowed.includes('fleet')) products.push({ id: 'fleet', name: 'Fleet', description: 'Manage printers', icon: 'printer', kind: 'external', href: FLEET_URL })
  const observe = observabilityUrl()
  if (observe && allowed.includes('observability')) products.push({ id: 'observability', name: 'Observability', description: 'Monitor services', icon: 'monitor', kind: 'external', href: observe })
  return products
}

export function appLinkFor (ua: string): string {
  return /android/i.test(ua) ? ANDROID_STORE_URL : MUON_APP_URL
}
