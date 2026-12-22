import { ADMIN_URL } from '@/services/account/links'
import { adminSiteLink, FLEET_URL, observabilityUrl, staffMenuItems, type StaffRole } from '@/services/admin/membership'

export type SuiteProductId = 'control' | 'library' | 'admin' | 'fleet' | 'observability' | 'slicer' | 'app' | 'store'

export interface SuiteProduct {
  id: SuiteProductId
  name: string
  description: string
  icon: string
  /** 'soon' has no address yet: a disabled row. */
  kind: 'route' | 'external' | 'soon'
  href: string
}

export const STORE_URL = '' // TODO(Jack): storefront URL
export const LIBRARY_URL = 'https://library.muon3d.com'
export const MUON_APP_URL = 'https://muon3d.com/app'
export const ANDROID_STORE_URL = 'https://play.google.com/store/apps/details?id=com.muon3d.app'

/**
 * The shared product rows (KAN-12378, KAN-12718): the same five, in the same order, as Fleet's and Admin's menu
 * (muon-fleet fleet-console/src/v3/products.ts). Admin, Fleet and Observability only for staff with access.
 */
export function suiteProducts (role: StaffRole | null): SuiteProduct[] {
  const products: SuiteProduct[] = [
    { id: 'control', name: 'Control', description: 'Your printers', icon: 'printer', kind: 'route', href: '/' },
    { id: 'library', name: 'Library', description: 'Models to print', icon: 'library', kind: 'external', href: LIBRARY_URL }
  ]
  const staff = staffMenuItems(role)
  if (staff.includes('admin')) {
    const external = adminSiteLink()
    products.push({ id: 'admin', name: 'Admin', description: 'People, reports and audit', icon: 'shield', kind: external ? 'external' : 'route', href: external ? ADMIN_URL : '/admin' })
  }
  if (staff.includes('fleet')) {
    products.push({ id: 'fleet', name: 'Fleet', description: 'Printers, releases and approvals', icon: 'printers', kind: 'external', href: FLEET_URL })
    const observe = observabilityUrl()
    products.push({ id: 'observability', name: 'Observability', description: observe ? 'Logs, metrics and alerts' : 'Coming soon', icon: 'pulse', kind: observe ? 'external' : 'soon', href: observe ?? '' })
  }
  return products
}

/** Control's own entries, under a divider and not part of the shared five (KAN-12460). */
export function suiteExtras (ua: string, storeUrl = STORE_URL): SuiteProduct[] {
  const extras: SuiteProduct[] = [
    { id: 'slicer', name: 'Slicer', description: 'Prepare a model for the M1', icon: 'slice', kind: 'route', href: '/slice' },
    { id: 'app', name: 'Phone app', description: 'Your printers on iPhone and Android', icon: 'phone', kind: 'external', href: appLinkFor(ua) }
  ]
  if (storeUrl) extras.push({ id: 'store', name: 'Store', description: 'Shop Muon3D', icon: 'card', kind: 'external', href: storeUrl })
  return extras
}

export function appLinkFor (ua: string): string {
  return /android/i.test(ua) ? ANDROID_STORE_URL : MUON_APP_URL
}
