import { ADMIN_URL } from '@/services/account/links'
import { adminSiteLink, FLEET_URL, observabilityUrl, staffMenuItems, type StaffRole } from '@/services/admin/membership'

export type SuiteProductId = 'control' | 'slicer' | 'design' | 'library' | 'app' | 'store' | 'admin' | 'fleet' | 'observability'

export interface SuiteProduct {
  id: SuiteProductId
  name: string
  description: string
  icon: string
  kind: 'route' | 'external'
  href: string
}

export const SLICER_URL = 'https://slicer.muon3d.com'
export const DESIGN_URL = 'https://design.muon3d.com'
export const STORE_URL = '' // TODO(Jack): storefront URL
export const LIBRARY_URL = 'https://library.muon3d.com'
export const MUON_APP_URL = 'https://muon3d.com/app'
export const ANDROID_STORE_URL = 'https://play.google.com/store/apps/details?id=com.muon3d.app'

export function suiteProducts (role: StaffRole | null, ua: string, storeUrl = STORE_URL): SuiteProduct[] {
  const products: SuiteProduct[] = [
    { id: 'control', name: 'Control', description: 'Your printers, files and sharing', icon: 'printer', kind: 'route', href: '/' },
    { id: 'slicer', name: 'Slicer', description: 'Prepare a model for the M1', icon: 'slice', kind: 'external', href: SLICER_URL },
    { id: 'design', name: 'Design', description: 'Create and edit CAD models', icon: 'edit', kind: 'external', href: DESIGN_URL },
    { id: 'library', name: 'Library', description: 'Models to browse, save and print', icon: 'library', kind: 'external', href: LIBRARY_URL }
  ]
  if (storeUrl) products.push({ id: 'store', name: 'Store', description: 'Shop Muon3D', icon: 'card', kind: 'external', href: storeUrl })

  const observe = observabilityUrl()
  const staff = staffMenuItems(role, observe)
  if (staff.includes('admin')) {
    const external = adminSiteLink()
    products.push({ id: 'admin', name: 'Admin', description: 'Manage Muon3D accounts', icon: 'shield', kind: external ? 'external' : 'route', href: external ? ADMIN_URL : '/admin' })
  }
  if (staff.includes('fleet')) products.push({ id: 'fleet', name: 'Fleet', description: 'Manage the printer fleet', icon: 'printers', kind: 'external', href: FLEET_URL })
  if (staff.includes('observability') && observe) products.push({ id: 'observability', name: 'Observability', description: 'Monitor service health', icon: 'pulse', kind: 'external', href: observe })

  products.push({ id: 'app', name: 'Phone app', description: 'Your printers on iPhone and Android', icon: 'phone', kind: 'external', href: appLinkFor(ua) })
  return products
}

export function appLinkFor (ua: string): string {
  return /android/i.test(ua) ? ANDROID_STORE_URL : MUON_APP_URL
}
