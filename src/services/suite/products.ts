import { staffMenuItems, type StaffRole } from '@/services/admin/membership'
// The list every Muon3D site shares. Change it here first; the other repositories' CI compares their copy with this one.
import list from './muon-products.json'

export type SuiteProductId = 'control' | 'library' | 'admin' | 'fleet' | 'observability' | 'slicer' | 'design' | 'app' | 'store'

export interface SuiteProduct {
  id: SuiteProductId
  name: string
  description: string
  icon: string
  kind: 'route' | 'external'
  href: string
}

/** The Library, for the links to it elsewhere in Control: the list's address, without its last slash. */
export const LIBRARY_URL = list.products.find(p => p.id === 'library')!.address!.replace(/\/$/, '')

export const ANDROID_STORE_URL = 'https://play.google.com/store/apps/details?id=com.muon3d.app'

const ICONS: Record<SuiteProductId, string> = {
  control: 'printer', library: 'library', slicer: 'slice', design: 'edit', app: 'phone', store: 'card', admin: 'shield', fleet: 'printers', observability: 'pulse'
}
const STAFF: readonly string[] = ['admin', 'fleet', 'observability']

/** The listed products that are live (address not null), in the shared order. */
function live (): SuiteProduct[] {
  return list.products.filter((p) => p.address !== null).map((p) => {
    const id = p.id as SuiteProductId
    const route = id === 'control' ? '/' : id === 'slicer' ? '/slice' : null
    return { id, name: p.name, description: p.description, icon: ICONS[id], kind: route ? 'route' : 'external', href: route ?? p.address as string }
  })
}

/** Everybody's products, above the divider. */
export function suiteProducts (ua: string): SuiteProduct[] {
  return live().filter((p) => !STAFF.includes(p.id)).map((p) => p.id === 'app' ? { ...p, href: appLinkFor(ua, p.href) } : p)
}

/** The staff products this person is offered, under the divider. */
export function suiteStaffProducts (role: StaffRole | null): SuiteProduct[] {
  const staff: readonly string[] = staffMenuItems(role)
  return live().filter((p) => staff.includes(p.id))
}

export function appLinkFor (ua: string, page: string): string {
  return /android/i.test(ua) ? ANDROID_STORE_URL : page
}
