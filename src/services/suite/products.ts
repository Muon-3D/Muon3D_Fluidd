import { FLEET_URL, staffMenuItems, type StaffMenuItem, type StaffRole } from '@/services/admin/membership'

export type SuiteProductId = 'control' | 'slicer' | 'library' | 'store' | 'app' | 'admin' | 'fleet' | 'observability'

export interface SuiteProduct {
  id: SuiteProductId
  name: string
  description: string
  icon: string
  kind: 'current' | 'route' | 'external' | 'app'
  href: string
  /** Muon3D staff only: shown below the others, when the signed-in account has the role. */
  staff?: boolean
}

export const LIBRARY_URL = 'https://library.muon3d.com'
export const STORE_URL = 'https://muon3d.com'
export const SLICER_URL = 'https://slicer.muon3d.com'
/** Hidden until KAN-7213 (membership.ts GRAFANA_ITEM_VISIBLE) says where Observability lives. */
export const OBSERVABILITY_URL = 'https://grafana.muon3d.com'
export const MUON_APP_URL = 'https://muon3d.com/app'
export const ANDROID_STORE_URL = 'https://play.google.com/store/apps/details?id=com.muon3d.app'

export const SUITE_PRODUCTS: readonly SuiteProduct[] = [
  { id: 'control', name: 'Control', description: 'Your printers, files and sharing', icon: 'printer', kind: 'current', href: '/' },
  { id: 'slicer', name: 'Slicer', description: 'Prepare a model for the M1', icon: 'slicer', kind: 'external', href: SLICER_URL },
  { id: 'library', name: 'Library', description: 'Models to browse, save and print', icon: 'library', kind: 'external', href: LIBRARY_URL },
  { id: 'store', name: 'Store', description: 'Printers, filament and parts', icon: 'store', kind: 'external', href: STORE_URL },
  { id: 'app', name: 'Muon app', description: 'Your printers on iPhone and Android', icon: 'phone', kind: 'app', href: MUON_APP_URL }
]

const STAFF_PRODUCTS: Record<StaffMenuItem, SuiteProduct> = {
  admin: { id: 'admin', name: 'Admin', description: 'Accounts, printers and support', icon: 'shield', kind: 'route', href: '/admin', staff: true },
  fleet: { id: 'fleet', name: 'Fleet', description: 'The printers Muon3D runs', icon: 'printers', kind: 'external', href: FLEET_URL, staff: true },
  grafana: { id: 'observability', name: 'Observability', description: 'Dashboards and alerts', icon: 'chart', kind: 'external', href: OBSERVABILITY_URL, staff: true }
}

/** The products this role may also open: the same gate as the account menu's "Muon3D staff" group. */
export function staffProducts (role: StaffRole | null): SuiteProduct[] {
  return staffMenuItems(role).map(item => STAFF_PRODUCTS[item])
}

export function appLinkFor (ua: string): string {
  return /android/i.test(ua) ? ANDROID_STORE_URL : MUON_APP_URL
}
