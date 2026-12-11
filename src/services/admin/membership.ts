/**
 * Whether this account is Muon staff, for the account menu's "Muon3D staff" group (KAN-5207, ADR Decision 7).
 * The console says so on `GET /v1/me` (`staff_role`: "admin", "moderator" or null).
 * This is the ONE place that reads it, and the menu stays on `/v1/me` permanently. `muon_admin` gates Fleet on the
 * server side. It fails closed: only exactly "admin" and "moderator" count; a missing, unknown (including the old
 * "staff") or malformed field means no group at all. It is a convenience gate that only hides things; the console
 * still enforces every call.
 */
import type { CloudAccount } from '@/services/muon-cloud/api'

export type StaffRole = 'admin' | 'moderator'

export function staffRole (account: Pick<CloudAccount, 'staff_role'> | null | undefined): StaffRole | null {
  const value = account?.staff_role
  if (value === 'admin') return 'admin'
  if (value === 'moderator') return 'moderator'
  return null
}

/** Grafana stays hidden until KAN-7213. */
export const GRAFANA_ITEM_VISIBLE = false

export const FLEET_URL = 'https://fleet.muon3d.com'

export const OBSERVABILITY_SITE_URL = 'https://observe.muon3d.com'

/**
 * Muon's own observability product (ADR decision 9): its button stays out of the menu until
 * VITE_CONTROL_OBSERVABILITY_LINK=true (default off), so nobody lands on a site that is not live yet.
 */
export function observabilityUrl (): string | null {
  return import.meta.env.VITE_CONTROL_OBSERVABILITY_LINK === 'true' ? OBSERVABILITY_SITE_URL : null
}

/**
 * The Admin button opens Control's own /admin page, as it always has, until admin.muon3d.com answers.
 * VITE_CONTROL_ADMIN_SITE_LINK=true (default off) sends it to that site in a new tab instead.
 */
export function adminSiteLink (): boolean {
  return import.meta.env.VITE_CONTROL_ADMIN_SITE_LINK === 'true'
}

export type StaffMenuItem = 'admin' | 'fleet' | 'observability' | 'grafana'

/** The items of the "Muon3D staff" group this role may see. An admin gets Admin, Fleet and (flag on) Observability; a moderator gets Admin only (no Fleet, no Grafana). */
export function staffMenuItems (role: StaffRole | null, observabilityLink: string | null = observabilityUrl()): StaffMenuItem[] {
  if (!role) return []
  const items: StaffMenuItem[] = ['admin']
  if (role === 'admin') items.push('fleet')
  if (role === 'admin' && observabilityLink) items.push('observability')
  if (role === 'admin' && GRAFANA_ITEM_VISIBLE) items.push('grafana')
  return items
}
